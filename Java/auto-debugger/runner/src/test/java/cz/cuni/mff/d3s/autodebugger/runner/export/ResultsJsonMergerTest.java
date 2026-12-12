package cz.cuni.mff.d3s.autodebugger.runner.export;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.runner.export.ResultsJsonWriter.ResultEntry;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class ResultsJsonMergerTest {

    @TempDir Path runDirectory;

    private static final Set<String> TEST_IDS = Set.of("T#a", "T#b", "T#c");

    private JsonNode readResultsJson() throws Exception {
        return new ObjectMapper().readTree(runDirectory.resolve(ResultsJsonWriter.FILE_NAME).toFile());
    }

    @Test
    void freshResultsReplaceThoseOfTheSameTestsAndOthersAreKept() throws Exception {
        ResultsJsonWriter.write(runDirectory, List.of(
                new ResultEntry("T#a", "passed", 5, null, null),
                new ResultEntry("T#b", "failed", 7, "java.lang.ArithmeticException: / by zero", "at T.b")), null);

        ResultsJsonMerger.mergeAndWrite(runDirectory,
                List.of(new ResultEntry("T#b", "passed", 3, null, null),
                        new ResultEntry("T#c", "timeout", 10_000, "Timed out after 10 s", null)),
                null, TEST_IDS);

        JsonNode results = readResultsJson().get("results");
        assertEquals(3, results.size());
        assertEquals("T#a", results.get(0).get("testId").asText());
        assertEquals("passed", results.get(0).get("status").asText());
        assertEquals("T#b", results.get(1).get("testId").asText());
        assertEquals("passed", results.get(1).get("status").asText());
        assertFalse(results.get(1).has("message"));
        assertEquals("timeout", results.get(2).get("status").asText());
        assertEquals("Timed out after 10 s", results.get(2).get("message").asText());
    }

    @Test
    void resultsOfTestsNoLongerInTestsJsonAreDropped() throws Exception {
        ResultsJsonWriter.write(runDirectory, List.of(new ResultEntry("Old#gone", "passed", 5, null, null)), null);

        ResultsJsonMerger.mergeAndWrite(runDirectory, List.of(new ResultEntry("T#a", "passed", 1, null, null)),
                null, TEST_IDS);

        JsonNode results = readResultsJson().get("results");
        assertEquals(1, results.size());
        assertEquals("T#a", results.get(0).get("testId").asText());
    }
}
