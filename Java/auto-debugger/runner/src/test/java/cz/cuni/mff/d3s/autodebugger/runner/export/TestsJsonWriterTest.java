package cz.cuni.mff.d3s.autodebugger.runner.export;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.runner.export.TestsJsonWriter.TestEntry;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class TestsJsonWriterTest {

    @TempDir Path tempDir;

    @Test
    void writesEveryTestWithItsDisplayFieldsLocationAndCalls() throws Exception {
        var tests = List.of(
                new TestEntry("com.example.CalculatorTest#testAdd_Scenario1", "testAdd_Scenario1",
                        "com.example.CalculatorTest", "CalculatorTest.java", 17, List.of(0, 2)),
                new TestEntry("com.example.CalculatorTest#testAdd_Scenario2", "testAdd_Scenario2",
                        "com.example.CalculatorTest", "CalculatorTest.java", 44, List.of()));

        Path written = TestsJsonWriter.write(tempDir, tests);

        JsonNode json = new ObjectMapper().readTree(written.toFile());
        assertEquals(1, json.get("schemaVersion").asInt());
        JsonNode first = json.get("tests").get(0);
        assertEquals("com.example.CalculatorTest#testAdd_Scenario1", first.get("testId").asText());
        assertEquals("testAdd_Scenario1", first.get("name").asText());
        assertEquals("com.example.CalculatorTest", first.get("group").asText());
        assertEquals("CalculatorTest.java", first.get("location").get("file").asText());
        assertEquals(17, first.get("location").get("line").asInt());
        assertEquals("[0,2]", first.get("callIndices").toString());
        assertEquals("[]", json.get("tests").get(1).get("callIndices").toString());
        assertFalse(Files.exists(tempDir.resolve("tests.json.tmp")));
    }

    @Test
    void deletesResultsOfEarlierTests() throws Exception {
        Files.writeString(tempDir.resolve("results.json"), "{}");

        TestsJsonWriter.write(tempDir, List.of());

        assertFalse(Files.exists(tempDir.resolve("results.json")));
    }
}
