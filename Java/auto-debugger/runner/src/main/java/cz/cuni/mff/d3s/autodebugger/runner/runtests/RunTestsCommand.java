package cz.cuni.mff.d3s.autodebugger.runner.runtests;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.runner.export.ResultsJsonMerger;
import cz.cuni.mff.d3s.autodebugger.runner.export.ResultsJsonWriter;
import cz.cuni.mff.d3s.autodebugger.runner.export.ResultsJsonWriter.ResultEntry;
import cz.cuni.mff.d3s.autodebugger.runner.export.TestClasspathFile;
import cz.cuni.mff.d3s.autodebugger.runner.export.TestsJsonWriter;
import cz.cuni.mff.d3s.autodebugger.testrunner.common.TestRunnerConfiguration;
import cz.cuni.mff.d3s.autodebugger.testrunner.java.JUnitTestRunner;
import cz.cuni.mff.d3s.autodebugger.testrunner.java.TestCompilationException;
import cz.cuni.mff.d3s.autodebugger.testrunner.java.TestCompiler;
import lombok.extern.slf4j.Slf4j;
import picocli.CommandLine;
import picocli.CommandLine.Command;
import picocli.CommandLine.Option;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Callable;

/**
 * {@code run-tests --run-dir <dir> [--test <testId>]...}: compiles and runs the selected tests of a recorded run, each
 * in its own JVM, and updates results.json. Needs only the run directory, no DiSL, so it can run next to an analysis.
 *
 * <p>Exit code 0 when the tests were executed, whatever their results; 1 when the execution failed as a whole (no
 * tests.json, unknown testId, compile error). The reason goes to results.json when it can be written: a compile error
 * as an {@code error} result of each selected test, the others as the top-level {@code error}.
 */
@Slf4j
@Command(name = RunTestsCommand.COMMAND_NAME, mixinStandardHelpOptions = true,
        description = "Runs tests of a recorded run and updates its results.json.")
public class RunTestsCommand implements Callable<Integer> {

    public static final String COMMAND_NAME = "run-tests";

    @Option(names = "--run-dir", required = true, description = "The run directory (the one with run.json).")
    Path runDirectory;

    @Option(names = "--test", paramLabel = "<testId>",
            description = "A testId from tests.json; repeat for more tests. Without it, every test runs.")
    List<String> selectedTestIds = new ArrayList<>();

    // Not part of the contract: the extension never passes it
    @Option(names = "--timeout-seconds", defaultValue = "10", description = "Time limit per test (default: 10).")
    int timeoutSeconds;

    public static int execute(String[] args) {
        return new CommandLine(new RunTestsCommand()).execute(args);
    }

    @Override
    public Integer call() throws Exception {
        if (!Files.isDirectory(runDirectory)) {
            System.err.println("Error: no run directory at " + runDirectory);
            return 1;
        }
        Path testsJson = runDirectory.resolve(TestsJsonWriter.FILE_NAME);
        if (!Files.exists(testsJson)) {
            System.err.println("Error: no " + TestsJsonWriter.FILE_NAME + " in " + runDirectory);
            return 1;
        }

        Map<String, String> testFileByTestId = readTestFileByTestId(testsJson);
        Set<String> testIdsToRun = selectedTestIds.isEmpty()
                ? new LinkedHashSet<>(testFileByTestId.keySet())
                : new LinkedHashSet<>(selectedTestIds);
        List<String> unknownTestIds = testIdsToRun.stream().filter(id -> !testFileByTestId.containsKey(id)).toList();
        if (!unknownTestIds.isEmpty()) {
            return failWholeExecution("No test with testId " + String.join(", ", unknownTestIds) + " in "
                    + TestsJsonWriter.FILE_NAME, testFileByTestId.keySet());
        }

        List<Path> classpath;
        Set<Path> compiledDirectories;
        try {
            classpath = TestClasspathFile.read(runDirectory);
            compiledDirectories = compileTestFiles(testIdsToRun, testFileByTestId, classpath);
        } catch (IOException | RuntimeException e) {
            log.error("Preparing the tests failed", e);
            if (isCompileError(e)) {
                // Only the selected tests' files were compiled, so the other tests' results stay valid
                return failSelectedTests(testIdsToRun, JUnitTestRunner.describeExecutionError(e),
                        testFileByTestId.keySet());
            }
            return failWholeExecution(JUnitTestRunner.describeExecutionError(e), testFileByTestId.keySet());
        }

        List<Path> testClasspath = new ArrayList<>(compiledDirectories);
        testClasspath.addAll(classpath);
        var testRunner = new IsolatedTestRunner(testClasspath, Duration.ofSeconds(timeoutSeconds));

        for (String testId : testIdsToRun) {
            System.out.println("Running " + testId);
            ResultEntry result = runOneTest(testRunner, testId);
            System.out.println(testId + ": " + result.status());
            // Written after each test, so the results so far survive if this process is killed
            ResultsJsonMerger.mergeAndWrite(runDirectory, List.of(result), null, testFileByTestId.keySet());
        }
        if (testIdsToRun.isEmpty()) {
            ResultsJsonMerger.mergeAndWrite(runDirectory, List.of(), null, testFileByTestId.keySet());
        }

        System.out.println(testIdsToRun.size() + " tests executed, results in "
                + runDirectory.resolve(ResultsJsonWriter.FILE_NAME));
        return 0;
    }

    /** The test's result, or an {@code error} result when it couldn't be run, so every selected test gets one. */
    private static ResultEntry runOneTest(IsolatedTestRunner testRunner, String testId) throws InterruptedException {
        int separator = testId.lastIndexOf('#');
        if ((separator <= 0) || (separator == testId.length() - 1)) {
            return new ResultEntry(testId, "error", 0, "The testId is not <class>#<method>", null);
        }
        try {
            ResultEntry result = testRunner.run(testId.substring(0, separator), testId.substring(separator + 1));
            // Keyed by the requested testId, so the extension finds the result whatever name JUnit reports
            return new ResultEntry(testId, result.status(), result.durationMs(), result.message(),
                    result.stackTrace());
        } catch (IOException | RuntimeException e) {
            log.error("Running {} failed", testId, e);
            return new ResultEntry(testId, "error", 0, "Running the test failed: " + e, null);
        }
    }

    /** Each test's source file, relative to the run directory, in the order of tests.json. */
    static Map<String, String> readTestFileByTestId(Path testsJson) throws IOException {
        Map<String, String> testFileByTestId = new LinkedHashMap<>();
        for (JsonNode test : new ObjectMapper().readTree(testsJson.toFile()).path("tests")) {
            testFileByTestId.put(test.get("testId").asText(), test.path("location").path("file").asText(null));
        }
        return testFileByTestId;
    }

    /** Compiles the files of the given tests and returns the directories the classes went to. */
    private Set<Path> compileTestFiles(Set<String> testIds, Map<String, String> testFileByTestId,
                                       List<Path> classpath) {
        var configBuilder = TestRunnerConfiguration.builder().workingDirectory(runDirectory);
        classpath.forEach(configBuilder::classpathEntry);
        TestRunnerConfiguration config = configBuilder.build();

        Set<Path> testFiles = new LinkedHashSet<>();
        for (String testId : testIds) {
            String file = testFileByTestId.get(testId);
            if (file == null) {
                throw new IllegalStateException("Test " + testId + " has no location.file in tests.json");
            }
            testFiles.add(runDirectory.resolve(file).toAbsolutePath().normalize());
        }

        System.out.println("Compiling " + testFiles.size() + " test files");
        new TestCompiler().compileTests(new ArrayList<>(testFiles), config);
        Set<Path> compiledDirectories = new LinkedHashSet<>();
        for (Path testFile : testFiles) {
            compiledDirectories.add(TestCompiler.getCompiledClassesDirectory(testFile));
        }
        return compiledDirectories;
    }

    private static boolean isCompileError(Exception e) {
        for (Throwable cause = e; cause != null; cause = cause.getCause()) {
            if (cause instanceof TestCompilationException) {
                return true;
            }
        }
        return false;
    }

    /** Writes {@code message} as an {@code error} result of each test in {@code testIds}; other results are kept. */
    private int failSelectedTests(Set<String> testIds, String message, Set<String> testIdsInTestsJson) {
        System.err.println("Error: " + message);
        List<ResultEntry> errorResults = testIds.stream()
                .map(testId -> new ResultEntry(testId, "error", 0, message, null))
                .toList();
        try {
            ResultsJsonMerger.mergeAndWrite(runDirectory, errorResults, null, testIdsInTestsJson);
        } catch (IOException e) {
            log.error("Failed to write the errors to results.json", e);
        }
        return 1;
    }

    private int failWholeExecution(String message, Set<String> testIdsInTestsJson) {
        System.err.println("Error: " + message);
        try {
            ResultsJsonMerger.mergeAndWrite(runDirectory, List.of(), message, testIdsInTestsJson);
        } catch (IOException e) {
            log.error("Failed to write the error to results.json", e);
        }
        return 1;
    }
}
