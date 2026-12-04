package cz.cuni.mff.d3s.autodebugger.runner.export;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.List;

/**
 * Writes results.json, the last result of each executed test, into the run's output directory.
 * The file is written to a temporary file first and then moved into place, so readers never see a partial file.
 */
public final class ResultsJsonWriter {

    public static final String FILE_NAME = "results.json";

    private static final ObjectMapper MAPPER = new ObjectMapper().enable(SerializationFeature.INDENT_OUTPUT);

    /**
     * One result of results.json.
     *
     * @param status     {@code passed}, {@code failed}, {@code error}, {@code timeout} or {@code skipped}
     * @param message    null for a test that passed or was skipped
     * @param stackTrace null when there is no exception
     */
    public record ResultEntry(String testId, String status, long durationMs, String message, String stackTrace) {}

    private ResultsJsonWriter() {}

    /**
     * @param errorMessage why the execution failed as a whole, e.g. the compiler output; null when it didn't
     */
    public static Path write(Path outputDirectory, List<ResultEntry> results, String errorMessage) throws IOException {
        Files.createDirectories(outputDirectory);
        Path target = outputDirectory.resolve(FILE_NAME);
        Path temp = outputDirectory.resolve(FILE_NAME + ".tmp");
        MAPPER.writeValue(temp.toFile(), toJson(results, errorMessage));
        Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        return target;
    }

    static ObjectNode toJson(List<ResultEntry> results, String errorMessage) {
        ObjectNode root = MAPPER.createObjectNode();
        root.put("schemaVersion", ContractConstants.SCHEMA_VERSION);
        if (errorMessage != null) {
            root.putObject("error").put("message", errorMessage);
        }

        var resultArray = root.putArray("results");
        for (ResultEntry result : results) {
            ObjectNode resultNode = resultArray.addObject();
            resultNode.put("testId", result.testId());
            resultNode.put("status", result.status());
            resultNode.put("durationMs", result.durationMs());
            if (result.message() != null) {
                resultNode.put("message", result.message());
            }
            if (result.stackTrace() != null) {
                resultNode.put("stackTrace", result.stackTrace());
            }
        }
        return root;
    }
}
