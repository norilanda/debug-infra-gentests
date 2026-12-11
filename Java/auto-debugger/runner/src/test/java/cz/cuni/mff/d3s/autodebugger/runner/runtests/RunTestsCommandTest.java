package cz.cuni.mff.d3s.autodebugger.runner.runtests;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.runner.export.ResultsJsonWriter;
import cz.cuni.mff.d3s.autodebugger.runner.export.TestClasspathFile;
import cz.cuni.mff.d3s.autodebugger.runner.export.TestsJsonWriter;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/** Runs run-tests on a hand-written test class, each test in a child JVM, as the extension would. */
class RunTestsCommandTest {

    @TempDir Path runDirectory;

    private static final String TEST_CLASS = "com.example.SampleTest";

    private static final String TEST_SOURCE = """
            package com.example;

            import org.junit.jupiter.api.Test;
            import static org.junit.jupiter.api.Assertions.assertEquals;

            public class SampleTest {
                @Test
                void check() {
                    assertEquals(2, 1 + 1);
                }

                @Test
                void checkMore() {
                    assertEquals(3, 1 + 1);
                }

                @Test
                void divideByZero() {
                    int zero = 0;
                    System.out.println(1 / zero);
                }

                @Test
                void hang() throws Exception {
                    Thread.sleep(60_000);
                }

                @Test
                void exitTheJvm() {
                    System.exit(3);
                }
            }
            """;

    private static final List<String> METHODS = List.of("check", "checkMore", "divideByZero", "hang", "exitTheJvm");

    @BeforeEach
    void writeRun() throws Exception {
        Files.writeString(runDirectory.resolve("SampleTest.java"), TEST_SOURCE);
        writeTestsJson(METHODS);
        TestClasspathFile.write(runDirectory, List.of());
    }

    private void writeTestsJson(List<String> methods) throws Exception {
        List<TestsJsonWriter.TestEntry> tests = new ArrayList<>();
        for (String method : methods) {
            tests.add(new TestsJsonWriter.TestEntry(TEST_CLASS + "#" + method, method, TEST_CLASS,
                    "SampleTest.java", 1, List.of()));
        }
        TestsJsonWriter.write(runDirectory, tests);
    }

    private int runTests(String... testIds) {
        List<String> args = new ArrayList<>(List.of("--run-dir", runDirectory.toString(), "--timeout-seconds", "3"));
        for (String testId : testIds) {
            args.add("--test");
            args.add(TEST_CLASS + "#" + testId);
        }
        return RunTestsCommand.execute(args.toArray(String[]::new));
    }

    private JsonNode readResultsJson() throws Exception {
        return new ObjectMapper().readTree(runDirectory.resolve(ResultsJsonWriter.FILE_NAME).toFile());
    }

    private Map<String, JsonNode> resultsByMethod() throws Exception {
        Map<String, JsonNode> byMethod = new HashMap<>();
        for (JsonNode result : readResultsJson().get("results")) {
            String testId = result.get("testId").asText();
            byMethod.put(testId.substring(testId.indexOf('#') + 1), result);
        }
        return byMethod;
    }

    @Test
    void everyTestGetsAResultEvenWhenOneHangsAndOneExitsTheJvm() throws Exception {
        assertEquals(0, runTests());

        Map<String, JsonNode> results = resultsByMethod();
        assertEquals(METHODS.size(), results.size());
        assertEquals("passed", results.get("check").get("status").asText());
        assertEquals("failed", results.get("checkMore").get("status").asText());
        assertEquals("failed", results.get("divideByZero").get("status").asText());
        assertEquals("java.lang.ArithmeticException: / by zero", results.get("divideByZero").get("message").asText());
        assertTrue(results.get("divideByZero").get("stackTrace").asText().contains("SampleTest.divideByZero"));
        assertEquals("timeout", results.get("hang").get("status").asText());
        assertEquals("Timed out after 3 s", results.get("hang").get("message").asText());
        assertEquals("error", results.get("exitTheJvm").get("status").asText());
        assertTrue(results.get("exitTheJvm").get("message").asText().contains("exit code 3"));
        assertFalse(readResultsJson().has("error"));
    }

    @Test
    void runsExactlyTheSelectedTestAndKeepsEarlierResults() throws Exception {
        assertEquals(0, runTests("divideByZero"));
        assertEquals(0, runTests("check"));

        Map<String, JsonNode> results = resultsByMethod();
        assertEquals(2, results.size(), "checkMore starts with check, but must not run");
        assertEquals("passed", results.get("check").get("status").asText());
        assertEquals("failed", results.get("divideByZero").get("status").asText());
    }

    @Test
    void compileErrorIsWrittenOnTheSelectedTestsAndOtherResultsAreKept() throws Exception {
        assertEquals(0, runTests("check", "divideByZero"));
        String validSource = Files.readString(runDirectory.resolve("SampleTest.java"));
        Files.writeString(runDirectory.resolve("SampleTest.java"), validSource.replace("1 + 1);", "1 + );"));

        assertEquals(1, runTests("check"));
        Map<String, JsonNode> results = resultsByMethod();
        assertEquals("error", results.get("check").get("status").asText());
        assertTrue(results.get("check").get("message").asText().contains("Compilation failed"));
        assertEquals("failed", results.get("divideByZero").get("status").asText(), "the earlier result is kept");
        assertFalse(readResultsJson().has("error"));

        Files.writeString(runDirectory.resolve("SampleTest.java"), validSource);
        assertEquals(0, runTests("check"));
        assertEquals("passed", resultsByMethod().get("check").get("status").asText());
    }

    @Test
    void missingClasspathFileIsTheRunErrorAndRemovedByTheNextSuccessfulRun() throws Exception {
        assertEquals(0, runTests("check"));
        Files.delete(runDirectory.resolve(TestClasspathFile.FILE_NAME));

        assertEquals(1, runTests("check"));
        assertTrue(readResultsJson().get("error").get("message").asText().contains(TestClasspathFile.FILE_NAME));
        assertEquals("passed", resultsByMethod().get("check").get("status").asText(), "the earlier result is kept");

        TestClasspathFile.write(runDirectory, List.of());
        assertEquals(0, runTests("check"));
        assertFalse(readResultsJson().has("error"));
    }

    @Test
    void unknownTestIdFailsWithoutRunningAnything() throws Exception {
        assertEquals(1, runTests("check", "noSuchTest"));

        JsonNode resultsJson = readResultsJson();
        assertEquals(0, resultsJson.get("results").size());
        assertTrue(resultsJson.get("error").get("message").asText().contains(TEST_CLASS + "#noSuchTest"));
    }

    @Test
    void testIdThatIsNotClassAndMethodGetsAnErrorAndOtherTestsStillRun() throws Exception {
        TestsJsonWriter.write(runDirectory, List.of(
                new TestsJsonWriter.TestEntry(TEST_CLASS + "#check", "check", TEST_CLASS, "SampleTest.java", 1, List.of()),
                new TestsJsonWriter.TestEntry(TEST_CLASS, "noMethod", TEST_CLASS, "SampleTest.java", 1, List.of())));

        assertEquals(0, RunTestsCommand.execute(new String[] {"--run-dir", runDirectory.toString()}));

        JsonNode results = readResultsJson().get("results");
        assertEquals(2, results.size());
        assertEquals("passed", results.get(0).get("status").asText());
        assertEquals(TEST_CLASS, results.get(1).get("testId").asText());
        assertEquals("error", results.get(1).get("status").asText());
    }

    @Test
    void missingTestsJsonFailsWithoutWritingResultsJson() throws Exception {
        Files.delete(runDirectory.resolve(TestsJsonWriter.FILE_NAME));

        assertEquals(1, runTests());
        assertFalse(Files.exists(runDirectory.resolve(ResultsJsonWriter.FILE_NAME)));
    }
}
