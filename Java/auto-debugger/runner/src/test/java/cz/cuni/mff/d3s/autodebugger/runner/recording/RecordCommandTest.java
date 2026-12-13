package cz.cuni.mff.d3s.autodebugger.runner.recording;

import cz.cuni.mff.d3s.autodebugger.runner.args.Arguments;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RecordCommandTest {

    private static final String ADD_TARGET =
            "{ \"signature\": \"com.example.Calculator.add(int,int)\", \"capture\": [\"0:int\", \"1:int\"] }";

    @TempDir
    Path workspace;

    private Path runDirectory;
    private Path lockFile;
    private Path dislHome;
    private final List<Arguments> startedRuns = new ArrayList<>();
    private final ByteArrayOutputStream stderr = new ByteArrayOutputStream();
    private PrintStream originalStderr;

    @BeforeEach
    void setUp() throws Exception {
        CalculatorJar.build(workspace);
        runDirectory = workspace.resolve("runs/calc");
        lockFile = workspace.resolve("record.lock");
        dislHome = Files.createDirectories(workspace.resolve("disl"));
        originalStderr = System.err;
        System.setErr(new PrintStream(stderr, true));
    }

    @AfterEach
    void restoreStderr() {
        System.setErr(originalStderr);
    }

    @Test
    void replacesAnEarlierRunWithTheRequestAndStartsTheFullRun() throws Exception {
        Files.createDirectories(runDirectory);
        Files.writeString(runDirectory.resolve("run.json"), RunDirectoryPreparerTest.EARLIER_RUN_JSON);
        Path request = writeRequest("[" + ADD_TARGET + "]");

        int exitCode = record(request);

        assertEquals(RecordCommand.EXIT_FINISHED, exitCode, stderr.toString());
        assertEquals(Files.readString(request), Files.readString(runDirectory.resolve("request.json")));
        assertTrue(Files.notExists(runDirectory.resolve("run.json")));
        assertEquals(1, startedRuns.size());
        assertEquals(runDirectory.toString(), startedRuns.get(0).outputDirectory);
    }

    @Test
    void keepsTheRequestWhenItsFileIsInTheRunDirectory() throws Exception {
        String requestJson = Files.readString(writeRequest("[" + ADD_TARGET + "]"));
        Files.createDirectories(runDirectory);
        Path requestInRunDirectory = Files.writeString(runDirectory.resolve("request.json"), requestJson);

        int exitCode = record(requestInRunDirectory);

        assertEquals(RecordCommand.EXIT_FINISHED, exitCode, stderr.toString());
        assertEquals(requestJson, Files.readString(requestInRunDirectory));
    }

    @Test
    void finishesWhenOnlyRunningTheTestsFailedButNotWhenRecordingFailed() throws Exception {
        Path request = writeRequest("[" + ADD_TARGET + "]");

        int afterRecording = record(request, writesRunJsonThenThrows("ok"));
        int afterFailedRecording = record(request, writesRunJsonThenThrows("failed"));

        assertEquals(RecordCommand.EXIT_FINISHED, afterRecording, stderr.toString());
        assertEquals(RecordCommand.EXIT_FAILED, afterFailedRecording);
    }

    @Test
    void refusesMoreThanOneTargetWithoutTouchingTheRunDirectory() throws Exception {
        Files.createDirectories(runDirectory);
        Files.writeString(runDirectory.resolve("run.json"), RunDirectoryPreparerTest.EARLIER_RUN_JSON);
        String resetTarget = "{ \"signature\": \"com.example.Calculator.reset()\", \"capture\": [\"static:int:count\"] }";

        int exitCode = record(writeRequest("[" + ADD_TARGET + ", " + resetTarget + "]"));

        assertEquals(RecordCommand.EXIT_FAILED, exitCode);
        assertTrue(stderr.toString().contains("one target procedure per run"), stderr.toString());
        assertTrue(Files.exists(runDirectory.resolve("run.json")));
        assertTrue(startedRuns.isEmpty());
    }

    @Test
    void refusesAtOnceWhileAnotherRecordingHoldsTheLock() throws Exception {
        Path request = writeRequest("[" + ADD_TARGET + "]");

        try (RecordingLock otherRecording = RecordingLock.tryAcquire(lockFile)) {
            assertNotNull(otherRecording);
            int exitCode = record(request);

            assertEquals(RecordCommand.EXIT_FAILED, exitCode);
            assertTrue(stderr.toString().contains("Another recording is running"), stderr.toString());
            assertTrue(Files.notExists(runDirectory));
            assertTrue(startedRuns.isEmpty());
        }
        // Released with the other recording
        assertEquals(RecordCommand.EXIT_FINISHED, record(request), stderr.toString());
    }

    @Test
    void refusesABadRequestWithoutCreatingTheRunDirectory() throws Exception {
        Path request = Files.writeString(workspace.resolve("request.json"), "{ \"schemaVersion\": 1 }");

        assertEquals(RecordCommand.EXIT_FAILED, record(request));
        assertTrue(Files.notExists(runDirectory));
    }

    private int record(Path request) {
        return record(request, startedRuns::add);
    }

    private int record(Path request, RecordCommand.RunStarter runStarter) {
        var command = new RecordCommand(lockFile, dislHome.toString(), runStarter);
        return RecordCommand.execute(
                new String[] {"--request", request.toString(), "--run-dir", runDirectory.toString()}, command);
    }

    /** A full run that writes run.json with {@code status}, then fails as running the tests does in Runner.run. */
    private RecordCommand.RunStarter writesRunJsonThenThrows(String status) {
        return arguments -> {
            try {
                Files.writeString(Path.of(arguments.outputDirectory, "run.json"),
                        "{ \"schemaVersion\": 1, \"targets\": [], \"status\": \"" + status + "\" }");
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
            throw new IllegalStateException("The generated tests don't compile");
        };
    }

    private Path writeRequest(String targets) throws Exception {
        String json = """
                {
                    "schemaVersion": 1, "name": "calc", "language": "java", "targets": %s, "baseDir": %s,
                    "java": { "jar": "calc.jar", "source": "src", "programArgs": ["x"] }
                }
                """.formatted(targets, RecordArgumentsMapperTest.quoted(workspace.toString()));
        return Files.writeString(workspace.resolve("request.json"), json);
    }
}
