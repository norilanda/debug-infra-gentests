package cz.cuni.mff.d3s.autodebugger.runner.export;

import cz.cuni.mff.d3s.autodebugger.runner.export.ResultsJsonWriter.ResultEntry;
import cz.cuni.mff.d3s.autodebugger.testrunner.common.TestResult;
import lombok.extern.slf4j.Slf4j;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Converts the test runner's results into results.json entries.
 */
@Slf4j
public final class TestResultConverter {

    /** Longer stack traces are cut, to keep results.json small. */
    static final int MAX_STACK_TRACE_LINES = 50;

    private TestResultConverter() {}

    /**
     * One entry per test, the last result winning if a test ran twice. Results whose testId isn't in
     * {@code testIdsInTestsJson} are dropped (and logged), since every result must belong to a test of tests.json.
     */
    public static List<ResultEntry> toResultEntries(List<TestResult> testResults, Set<String> testIdsInTestsJson) {
        Map<String, ResultEntry> entriesByTestId = new LinkedHashMap<>();
        for (TestResult testResult : testResults) {
            ResultEntry entry = toResultEntry(testResult);
            if (!testIdsInTestsJson.contains(entry.testId())) {
                log.warn("Result of {} not written to results.json: no such test in tests.json", entry.testId());
                continue;
            }
            entriesByTestId.put(entry.testId(), entry);
        }
        return new ArrayList<>(entriesByTestId.values());
    }

    public static ResultEntry toResultEntry(TestResult testResult) {
        String status = toContractStatus(testResult);
        boolean hasMessage = status.equals("failed") || status.equals("error");
        return new ResultEntry(
                testResult.getTestClassName() + "#" + testResult.getTestName(),
                status,
                (testResult.getExecutionTime() != null) ? testResult.getExecutionTime().toMillis() : 0,
                hasMessage ? testResult.getErrorMessage().orElse(null) : null,
                testResult.getStackTrace().map(TestResultConverter::cutStackTrace).orElse(null));
    }

    private static String toContractStatus(TestResult testResult) {
        return switch (testResult.getStatus()) {
            case PASSED -> "passed";
            // JUnit doesn't tell a failed assertion from an exception thrown by the code under test
            case FAILED -> "failed";
            // ABORTED: a JUnit assumption failed, so the test didn't run
            case SKIPPED, ABORTED -> "skipped";
            case RUNNING -> "error";
        };
    }

    static String cutStackTrace(String stackTrace) {
        String trimmed = stackTrace.stripTrailing();
        String[] lines = trimmed.split("\n", -1);
        if (lines.length <= MAX_STACK_TRACE_LINES) {
            return trimmed;
        }
        int cutLineCount = lines.length - MAX_STACK_TRACE_LINES;
        return String.join("\n", List.of(lines).subList(0, MAX_STACK_TRACE_LINES))
                + "\n\t... " + cutLineCount + " more lines";
    }
}
