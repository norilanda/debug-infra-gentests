package cz.cuni.mff.d3s.autodebugger.runner.export;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.runner.export.ResultsJsonWriter.ResultEntry;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ResultsJsonWriterTest {

    @TempDir Path tempDir;

    @Test
    void writesEveryResultWithMessageAndStackTraceOnlyWhenPresent() throws Exception {
        var results = List.of(
                new ResultEntry("com.example.DividerTest#testDivide_Scenario1", "passed", 2, null, null),
                new ResultEntry("com.example.DividerTest#testDivide_Scenario2", "failed", 3,
                        "java.lang.ArithmeticException: / by zero",
                        "java.lang.ArithmeticException: / by zero\n\tat com.example.Divider.divide(Divider.java:7)"));

        Path written = ResultsJsonWriter.write(tempDir, results, null);

        JsonNode json = new ObjectMapper().readTree(written.toFile());
        assertEquals(1, json.get("schemaVersion").asInt());
        assertFalse(json.has("error"));
        JsonNode passed = json.get("results").get(0);
        assertEquals("com.example.DividerTest#testDivide_Scenario1", passed.get("testId").asText());
        assertEquals("passed", passed.get("status").asText());
        assertEquals(2, passed.get("durationMs").asLong());
        assertFalse(passed.has("message"));
        assertFalse(passed.has("stackTrace"));
        JsonNode failed = json.get("results").get(1);
        assertEquals("java.lang.ArithmeticException: / by zero", failed.get("message").asText());
        assertTrue(failed.get("stackTrace").asText().contains("Divider.java:7"));
        assertFalse(Files.exists(tempDir.resolve("results.json.tmp")));
    }
}
