package cz.cuni.mff.d3s.autodebugger.runner.export;

import cz.cuni.mff.d3s.autodebugger.runner.export.ResultsJsonWriter.ResultEntry;
import cz.cuni.mff.d3s.autodebugger.testrunner.common.TestResult;
import cz.cuni.mff.d3s.autodebugger.testrunner.common.TestStatus;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.*;

class TestResultConverterTest {

    private static final String TEST_CLASS = "com.example.DividerTest";

    private static TestResult testResult(String method, TestStatus status, String message, String stackTrace) {
        return TestResult.builder()
                .testClassName(TEST_CLASS)
                .testName(method)
                .status(status)
                .executionTime(Duration.ofMillis(3))
                .errorMessage(message)
                .stackTrace(stackTrace)
                .build();
    }

    @Test
    void failedTestKeepsItsMessageAndStackTraceUnderTheTestId() {
        ResultEntry entry = TestResultConverter.toResultEntry(testResult("testDivide_Scenario2", TestStatus.FAILED,
                "java.lang.ArithmeticException: / by zero",
                "java.lang.ArithmeticException: / by zero\n\tat com.example.Divider.divide(Divider.java:7)\n"));

        assertEquals("com.example.DividerTest#testDivide_Scenario2", entry.testId());
        assertEquals("failed", entry.status());
        assertEquals(3, entry.durationMs());
        assertEquals("java.lang.ArithmeticException: / by zero", entry.message());
        assertEquals("java.lang.ArithmeticException: / by zero\n\tat com.example.Divider.divide(Divider.java:7)",
                entry.stackTrace());
    }

    @Test
    void mapsTheRunnerStatusesToTheContractStatuses() {
        assertEquals("passed", TestResultConverter.toResultEntry(testResult("a", TestStatus.PASSED, null, null)).status());
        assertEquals("skipped", TestResultConverter.toResultEntry(testResult("b", TestStatus.SKIPPED, null, null)).status());
        assertEquals("skipped", TestResultConverter.toResultEntry(testResult("c", TestStatus.ABORTED, null, null)).status());
    }

    @Test
    void longStackTraceIsCutAndSaysHowManyLinesWereLeftOut() {
        String stackTrace = IntStream.range(0, 60).mapToObj(i -> "\tat Frame" + i).collect(Collectors.joining("\n"));

        String cut = TestResultConverter.cutStackTrace(stackTrace);

        List<String> lines = cut.lines().toList();
        assertEquals(TestResultConverter.MAX_STACK_TRACE_LINES + 1, lines.size());
        assertEquals("\tat Frame49", lines.get(49));
        assertEquals("\t... 10 more lines", lines.get(50));
    }

    @Test
    void aTestThatRanTwiceKeepsItsLastResult() {
        var results = List.of(
                testResult("testDivide_Scenario1", TestStatus.FAILED, "first", null),
                testResult("testDivide_Scenario1", TestStatus.PASSED, null, null));

        List<ResultEntry> entries = TestResultConverter.toResultEntries(results,
                Set.of("com.example.DividerTest#testDivide_Scenario1"));

        assertEquals(1, entries.size());
        assertEquals("passed", entries.get(0).status());
    }
}
