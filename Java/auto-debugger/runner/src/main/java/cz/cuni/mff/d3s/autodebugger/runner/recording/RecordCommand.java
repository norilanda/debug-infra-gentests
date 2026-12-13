package cz.cuni.mff.d3s.autodebugger.runner.recording;

import cz.cuni.mff.d3s.autodebugger.runner.Runner;
import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.runner.args.Arguments;
import cz.cuni.mff.d3s.autodebugger.runner.export.RunJsonWriter;
import lombok.extern.slf4j.Slf4j;
import picocli.CommandLine;
import picocli.CommandLine.Command;
import picocli.CommandLine.Option;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.concurrent.Callable;

/**
 * {@code record --request <file> --run-dir <dir>}: the full run (record the calls, generate and run the tests) of the
 * target in a request file, into a run directory. Maps the request onto the full run's arguments and calls
 * {@link Runner#run}, so it behaves like the full run's command line.
 *
 * <p>Exit code 0 when the full run finished, even if its tests then failed to run, 1 otherwise. Everything checked
 * before the run directory is touched (the request, one target, the jar, the paths, the lock) fails without a
 * run.json, with the reason on stderr.
 */
@Slf4j
@Command(name = RecordCommand.COMMAND_NAME, mixinStandardHelpOptions = true,
        description = "Records the calls of the target in a request file and generates and runs its tests.")
public class RecordCommand implements Callable<Integer> {

    public static final String COMMAND_NAME = "record";
    static final int EXIT_FINISHED = 0;
    static final int EXIT_FAILED = 1;
    private static final String DISL_HOME_ENV = "DISL_HOME";
    private static final String RUN_STATUS_OK = "ok";

    @Option(names = "--request", required = true, description = "The request file (request.schema.json).")
    Path requestFile;

    @Option(names = "--run-dir", required = true,
            description = "The run directory: created, or emptied if it holds an earlier run.")
    Path runDirectory;

    private final Path lockFile;
    private final String dislHomeFromEnvironment;
    private final RunStarter runStarter;

    /** The full run, replaceable in tests, which have no DiSL. */
    interface RunStarter {
        void run(Arguments arguments);
    }

    RecordCommand(Path lockFile, String dislHomeFromEnvironment, RunStarter runStarter) {
        this.lockFile = lockFile;
        this.dislHomeFromEnvironment = dislHomeFromEnvironment;
        this.runStarter = runStarter;
    }

    public static int execute(String[] args) {
        return execute(args, new RecordCommand(RecordingLock.DEFAULT_LOCK_FILE, System.getenv(DISL_HOME_ENV),
                Runner::run));
    }

    static int execute(String[] args, RecordCommand command) {
        return new CommandLine(command).execute(args);
    }

    @Override
    public Integer call() {
        Arguments arguments;
        byte[] requestBytes;
        try {
            // Kept in memory, since the request file may itself be in the run directory, which is emptied below
            requestBytes = Files.readAllBytes(requestFile);
            RecordRequest request = RecordRequest.read(requestFile);
            if (request.targets().size() > 1) {
                return fail("The Java backend records one target procedure per run; the request has "
                        + request.targets().size() + " targets");
            }
            Path absoluteRunDirectory = runDirectory.toAbsolutePath().normalize();
            arguments = RecordArgumentsMapper.toArguments(request, absoluteRunDirectory, dislHomeFromEnvironment);
            arguments.validateOrThrow();
        } catch (IOException | RuntimeException e) {
            log.error("The request can't be recorded", e);
            return fail(e.getMessage());
        }

        try (RecordingLock lock = RecordingLock.tryAcquire(lockFile)) {
            if (lock == null) {
                return fail("Another recording is running; wait for it to finish or cancel it (lock: "
                        + lockFile + ")");
            }
            RunDirectoryPreparer.createOrEmpty(runDirectory);
            writeRequestIntoRunDirectory(requestBytes);
            // From here on run.json is written whatever happens, with the status of the run
            try {
                runStarter.run(arguments);
            } catch (RuntimeException e) {
                if (!recordedCallsAndGeneratedTests()) {
                    throw e;
                }
                // Only running the tests failed: the contract counts the run as finished, and results.json says why
                log.error("Running the generated tests failed", e);
                System.err.println("Running the generated tests failed: " + e.getMessage());
            }
            return EXIT_FINISHED;
        } catch (Exception e) {
            log.error("Recording failed", e);
            return fail(e.getMessage());
        }
    }

    /** Whether this run's run.json says that recording the calls and generating the tests succeeded. */
    private boolean recordedCallsAndGeneratedTests() {
        Path runJson = runDirectory.resolve(RunJsonWriter.FILE_NAME);
        try {
            return Files.exists(runJson)
                    && RUN_STATUS_OK.equals(new ObjectMapper().readTree(runJson.toFile()).path("status").asText());
        } catch (IOException e) {
            log.error("Can't read {}", runJson, e);
            return false;
        }
    }

    /** Written under a temporary name and renamed, like the other run files. */
    private void writeRequestIntoRunDirectory(byte[] requestBytes) throws IOException {
        Path temporary = runDirectory.resolve(RunDirectoryPreparer.REQUEST_FILE_NAME + ".tmp");
        Files.write(temporary, requestBytes);
        Files.move(temporary, runDirectory.resolve(RunDirectoryPreparer.REQUEST_FILE_NAME),
                StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
    }

    private static int fail(String message) {
        System.err.println("Error: " + message);
        return EXIT_FAILED;
    }
}
