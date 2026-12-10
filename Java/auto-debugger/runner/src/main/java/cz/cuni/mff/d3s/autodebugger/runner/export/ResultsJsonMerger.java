package cz.cuni.mff.d3s.autodebugger.runner.export;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.runner.export.ResultsJsonWriter.ResultEntry;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Updates results.json after {@code run-tests}: the fresh results replace those of the same tests, results of the other
 * tests are kept, and the top-level error is replaced by {@code errorMessage} (removed when it is null).
 */
public final class ResultsJsonMerger {

    private ResultsJsonMerger() {}

    /**
     * @param testIdsInTestsJson results of tests no longer in tests.json are dropped, as every result must belong to one
     */
    public static Path mergeAndWrite(Path runDirectory, List<ResultEntry> freshResults, String errorMessage,
                                     Set<String> testIdsInTestsJson) throws IOException {
        Map<String, ResultEntry> resultsByTestId = new LinkedHashMap<>();
        for (ResultEntry kept : readResults(runDirectory.resolve(ResultsJsonWriter.FILE_NAME))) {
            if (testIdsInTestsJson.contains(kept.testId())) {
                resultsByTestId.put(kept.testId(), kept);
            }
        }
        for (ResultEntry fresh : freshResults) {
            resultsByTestId.put(fresh.testId(), fresh);
        }
        return ResultsJsonWriter.write(runDirectory, new ArrayList<>(resultsByTestId.values()), errorMessage);
    }

    static List<ResultEntry> readResults(Path resultsJson) throws IOException {
        List<ResultEntry> results = new ArrayList<>();
        if (!Files.exists(resultsJson)) {
            return results;
        }
        for (JsonNode result : new ObjectMapper().readTree(resultsJson.toFile()).path("results")) {
            results.add(new ResultEntry(
                    result.get("testId").asText(),
                    result.get("status").asText(),
                    result.path("durationMs").asLong(0),
                    textOrNull(result, "message"),
                    textOrNull(result, "stackTrace")));
        }
        return results;
    }

    private static String textOrNull(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return ((value == null) || value.isNull()) ? null : value.asText();
    }
}
