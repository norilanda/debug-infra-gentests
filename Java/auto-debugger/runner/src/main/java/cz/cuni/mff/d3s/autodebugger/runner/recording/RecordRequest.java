package cz.cuni.mff.d3s.autodebugger.runner.recording;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.runner.export.ContractConstants;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * The request file of the {@code record} command, checked against the contract's request.schema.json. Only the
 * {@code java} language is accepted; its part is kept as JSON for {@link RecordArgumentsMapper}.
 */
public record RecordRequest(String name, List<Target> targets, Path baseDir, JsonNode javaPart) {

    public static final String LANGUAGE = "java";

    public record Target(String signature, List<String> captureKeys) {}

    public static RecordRequest read(Path requestFile) throws IOException {
        return fromJson(new ObjectMapper().readTree(requestFile.toFile()));
    }

    /** @throws IllegalArgumentException naming the first key that breaks the contract */
    static RecordRequest fromJson(JsonNode root) {
        if ((root == null) || !root.isObject()) {
            throw new IllegalArgumentException("The request must be a JSON object");
        }
        if (!root.path("schemaVersion").isInt()
                || (root.path("schemaVersion").asInt() != ContractConstants.SCHEMA_VERSION)) {
            throw new IllegalArgumentException("The request's \"schemaVersion\" must be "
                    + ContractConstants.SCHEMA_VERSION + ", got " + root.path("schemaVersion"));
        }
        String name = requiredText(root, "name");
        String language = requiredText(root, "language");
        if (!language.equals(LANGUAGE)) {
            throw new IllegalArgumentException("The Java backend records only language \"" + LANGUAGE
                    + "\", the request has \"" + language + "\"");
        }

        JsonNode targetsJson = root.path("targets");
        if (!targetsJson.isArray() || targetsJson.isEmpty()) {
            throw new IllegalArgumentException("The request's \"targets\" must be a list of at least one target");
        }
        List<Target> targets = new ArrayList<>();
        for (JsonNode targetJson : targetsJson) {
            targets.add(readTarget(targetJson));
        }

        Path baseDir = Path.of(requiredText(root, "baseDir"));
        if (!baseDir.isAbsolute()) {
            throw new IllegalArgumentException("The request's \"baseDir\" must be an absolute path, got " + baseDir);
        }
        JsonNode javaPart = root.path(LANGUAGE);
        if (!javaPart.isMissingNode() && !javaPart.isObject()) {
            throw new IllegalArgumentException("The request's \"" + LANGUAGE + "\" part must be an object");
        }
        return new RecordRequest(name, targets, baseDir, javaPart);
    }

    private static Target readTarget(JsonNode targetJson) {
        if (!targetJson.isObject()) {
            throw new IllegalArgumentException("Each of the request's \"targets\" must be an object");
        }
        String signature = requiredText(targetJson, "signature");
        JsonNode captureJson = targetJson.path("capture");
        if (!captureJson.isArray()) {
            throw new IllegalArgumentException("The \"capture\" of target " + signature + " must be a list");
        }
        List<String> captureKeys = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (JsonNode key : captureJson) {
            if (!key.isTextual() || key.asText().isEmpty()) {
                throw new IllegalArgumentException("The \"capture\" of target " + signature
                        + " must hold non-empty strings, got " + key);
            }
            if (!seen.add(key.asText())) {
                throw new IllegalArgumentException("The \"capture\" of target " + signature + " lists \""
                        + key.asText() + "\" twice");
            }
            captureKeys.add(key.asText());
        }
        return new Target(signature, captureKeys);
    }

    private static String requiredText(JsonNode object, String key) {
        JsonNode value = object.path(key);
        if (!value.isTextual() || value.asText().isEmpty()) {
            throw new IllegalArgumentException("The request needs \"" + key + "\" as a non-empty string");
        }
        return value.asText();
    }
}
