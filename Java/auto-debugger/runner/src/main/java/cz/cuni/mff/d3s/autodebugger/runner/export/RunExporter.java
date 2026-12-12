package cz.cuni.mff.d3s.autodebugger.runner.export;

import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.model.common.RunConfiguration;
import cz.cuni.mff.d3s.autodebugger.model.common.tests.TestSuite;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.RecordedEvents;
import cz.cuni.mff.d3s.autodebugger.model.java.JavaRunConfiguration;
import cz.cuni.mff.d3s.autodebugger.runner.args.Arguments;
import cz.cuni.mff.d3s.autodebugger.runner.factories.TestRunnerFactory;
import cz.cuni.mff.d3s.autodebugger.testrunner.common.TestExecutionResult;
import cz.cuni.mff.d3s.autodebugger.testrunner.common.TestResult;
import cz.cuni.mff.d3s.autodebugger.testrunner.common.TestSuiteStatus;
import cz.cuni.mff.d3s.autodebugger.testgenerator.java.JavaTestMethodScanner;
import lombok.extern.slf4j.Slf4j;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.ObjectInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Writes the contract files of a run into its output directory. This is the one entry point the runner calls.
 * Export failures are logged and never replace the run's own error.
 */
@Slf4j
public final class RunExporter {

    private RunExporter() {}

    /**
     * Writes run.json. {@code config} is null when the run configuration could not be created; then the captured
     * values are unknown and the output directory is taken from the arguments, and without an explicit output
     * directory nothing is written. {@code failure} is null when the run succeeded. {@code createdAt} is written
     * in whole seconds. {@code callCount} is what {@link #writeTraceJson} returned, or null if trace.json wasn't
     * written; {@code testCount} is what {@link #writeTestsJson} returned, or null if tests.json wasn't written.
     */
    public static void writeRunJson(Arguments arguments, RunConfiguration config, Instant createdAt, Throwable failure,
                                    Integer callCount, Integer testCount) {
        try {
            Path outputDirectory = config != null ? config.getOutputDirectory()
                    : arguments.outputDirectory != null ? Path.of(arguments.outputDirectory) : null;
            if (outputDirectory == null) {
                log.warn("No output directory known, run.json not written");
                return;
            }

            // trace.json belongs to this run only if this run wrote it; otherwise remove one left from an earlier run
            if ((callCount == null) && Files.deleteIfExists(outputDirectory.resolve(TraceJsonWriter.FILE_NAME))) {
                log.info("Deleted trace.json of an earlier run in {}", outputDirectory);
            }

            // The same for tests.json, and results.json goes with it, since its results belong to those old tests
            if (testCount == null) {
                for (String fileName : List.of(TestsJsonWriter.FILE_NAME, ResultsJsonWriter.FILE_NAME)) {
                    if (Files.deleteIfExists(outputDirectory.resolve(fileName))) {
                        log.info("Deleted {} of an earlier run in {}", fileName, outputDirectory);
                    }
                }
            }

            var summary = new RunJsonWriter.RunSummary(
                    arguments.language.getIdentifier(),
                    arguments.targetMethodReference,
                    config != null ? CapturedIdentifiers.from(config.getExportableValues()) : List.of(),
                    arguments.traceMode != null ? arguments.traceMode.toLowerCase(Locale.ROOT) : null,
                    failure == null,
                    failure == null ? null : describe(failure),
                    createdAt.truncatedTo(ChronoUnit.SECONDS),
                    callCount,
                    testCount);
            Path written = RunJsonWriter.write(outputDirectory, summary);
            log.info("Run summary written to: {}", written);
        } catch (Exception e) {
            log.error("Failed to write run.json", e);
        }
    }

    /**
     * Writes trace.json from the calls file the collector wrote: reads the hook events, pairs them into calls and
     * writes the calls with their values converted to the contract's value kinds.
     *
     * @param config        the run configuration (output directory and captured values)
     * @param callsFilePath the calls file ({@code traces/calls-<runId>.ser})
     * @return the number of calls written, or null if trace.json wasn't written (the reason is logged)
     */
    public static Integer writeTraceJson(RunConfiguration config, Path callsFilePath) {
        try {
            if ((callsFilePath == null) || !Files.exists(callsFilePath)) {
                log.warn("No calls file at {}, trace.json not written", callsFilePath);
                return null;
            }

            List<RecordedCall> calls = CallPairer.pair(readRecordedEvents(callsFilePath).getEvents());
            List<CapturedIdentifiers.Captured> captured = CapturedIdentifiers.from(config.getExportableValues());
            Path written = TraceJsonWriter.write(config.getOutputDirectory(), calls, captured);
            log.info("Trace with {} calls written to: {}", calls.size(), written);
            return calls.size();
        } catch (Exception e) {
            log.error("Failed to write trace.json", e);
            return null;
        }
    }

    /**
     * Writes tests.json: the test methods found in the generated test files, each linked to the recorded calls it
     * reproduces. Tests whose generator didn't report their inputs (e.g. AI-assisted) get no calls.
     *
     * @param config        the run configuration (output directory)
     * @param callsFilePath the calls file ({@code traces/calls-<runId>.ser}); without it, no test gets calls
     * @param testSuite     the generated test files and the inputs of their tests
     * @return the number of tests written, or null if tests.json wasn't written (the reason is logged)
     */
    public static Integer writeTestsJson(RunConfiguration config, Path callsFilePath, TestSuite testSuite) {
        try {
            Path outputDirectory = config.getOutputDirectory();
            List<RecordedCall> calls = ((callsFilePath != null) && Files.exists(callsFilePath))
                    ? CallPairer.pair(readRecordedEvents(callsFilePath).getEvents())
                    : List.of();
            Map<String, List<Integer>> callIndicesByTestMethod =
                    TestCallMatcher.callIndicesByTestMethod(testSuite.getTestInputs(), calls);

            List<TestsJsonWriter.TestEntry> tests = new ArrayList<>();
            for (Path testFile : testSuite.getTestFiles()) {
                String relativeFile = outputDirectory.toAbsolutePath().relativize(testFile.toAbsolutePath())
                        .toString().replace('\\', '/');
                for (JavaTestMethodScanner.TestMethod method : JavaTestMethodScanner.scan(testFile)) {
                    tests.add(new TestsJsonWriter.TestEntry(
                            method.className() + "#" + method.methodName(),
                            method.methodName(),
                            method.className(),
                            relativeFile,
                            method.line(),
                            callIndicesByTestMethod.getOrDefault(method.methodName(), List.of())));
                }
            }
            Path written = TestsJsonWriter.write(outputDirectory, tests);
            log.info("{} tests written to: {}", tests.size(), written);
            return tests.size();
        } catch (Exception e) {
            log.error("Failed to write tests.json", e);
            return null;
        }
    }

    /** Writes the classpath that {@code run-tests} compiles and runs the tests with, the same as the full run's. */
    public static void writeTestClasspathFile(RunConfiguration config) {
        try {
            if (!(config instanceof JavaRunConfiguration javaConfig)) {
                log.warn("Not a Java run, {} not written", TestClasspathFile.FILE_NAME);
                return;
            }
            Path written = TestClasspathFile.write(config.getOutputDirectory(),
                    TestRunnerFactory.testClasspathEntries(javaConfig));
            log.info("Test classpath written to: {}", written);
        } catch (Exception e) {
            log.error("Failed to write {}", TestClasspathFile.FILE_NAME, e);
        }
    }

    /**
     * Writes results.json from the full run's test execution. Written only next to a tests.json, since every result
     * must belong to one of its tests.
     */
    public static void writeResultsJson(RunConfiguration config, TestExecutionResult execution) {
        try {
            String errorMessage = execution.getExecutionErrorMessage();
            if ((errorMessage == null) && (execution.getOverallStatus() == TestSuiteStatus.ERROR)) {
                errorMessage = "Test execution failed, see the log for details";
            }
            writeResultsJson(config.getOutputDirectory(), execution.getTestResults(), errorMessage);
        } catch (Exception e) {
            log.error("Failed to write results.json", e);
        }
    }

    /** Writes results.json for a test execution that threw before it had any results, with the exception as its error. */
    public static void writeResultsJsonForFailedExecution(RunConfiguration config, Throwable failure) {
        try {
            writeResultsJson(config.getOutputDirectory(), List.of(), describe(failure));
        } catch (Exception e) {
            log.error("Failed to write results.json", e);
        }
    }

    static void writeResultsJson(Path outputDirectory, List<TestResult> testResults, String errorMessage) {
        try {
            Path testsJson = outputDirectory.resolve(TestsJsonWriter.FILE_NAME);
            if (!Files.exists(testsJson)) {
                log.warn("No tests.json in {}, results.json not written", outputDirectory);
                return;
            }
            List<ResultsJsonWriter.ResultEntry> results =
                    TestResultConverter.toResultEntries(testResults, readTestIds(testsJson));
            Path written = ResultsJsonWriter.write(outputDirectory, results, errorMessage);
            log.info("{} test results written to: {}", results.size(), written);
        } catch (Exception e) {
            log.error("Failed to write results.json", e);
        }
    }

    private static Set<String> readTestIds(Path testsJson) throws IOException {
        Set<String> testIds = new HashSet<>();
        for (var test : new ObjectMapper().readTree(testsJson.toFile()).get("tests")) {
            testIds.add(test.get("testId").asText());
        }
        return testIds;
    }

    private static RecordedEvents readRecordedEvents(Path callsFilePath) throws IOException, ClassNotFoundException {
        try (var in = new ObjectInputStream(new BufferedInputStream(Files.newInputStream(callsFilePath)))) {
            return (RecordedEvents) in.readObject();
        }
    }

    /** The exception's message, followed by its causes' messages, e.g. "Failed to create run configuration: DiSL home ...". */
    static String describe(Throwable failure) {
        var parts = new ArrayList<String>();
        for (Throwable t = failure; t != null && parts.size() < 5; t = t.getCause()) {
            String message = t.getMessage() != null && !t.getMessage().isBlank() ? t.getMessage() : t.getClass().getName();
            if (parts.isEmpty() || !parts.get(parts.size() - 1).contains(message)) {
                parts.add(message);
            }
        }
        return String.join(": ", parts);
    }
}
