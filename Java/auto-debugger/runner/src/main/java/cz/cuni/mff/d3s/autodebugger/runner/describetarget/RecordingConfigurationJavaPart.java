package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.File;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * The {@code java} part of one configuration in the extension's recording configuration file
 * ({@code .vscode/auto-debugger.json}): the source folders and classpath that resolve the target's types. Relative
 * paths are resolved against the workspace folder, the parent of the folder that holds the file; {@code ~} is the
 * home directory.
 */
public record RecordingConfigurationJavaPart(List<Path> sourceFolders, List<Path> classpath) {

    private static final String CONFIGURATIONS_KEY = "configurations";
    private static final String CONFIGURATION_NAME_KEY = "name";
    private static final String JAVA_PART_KEY = "java";
    private static final String SOURCE_KEY = "source";
    private static final String CLASSPATH_KEY = "classpath";
    private static final String HOME_DIRECTORY = "~";

    static RecordingConfigurationJavaPart read(Path configFile, String configurationName) throws IOException {
        JsonNode root = new ObjectMapper().readTree(configFile.toFile());
        JsonNode configuration = null;
        for (JsonNode candidate : root.path(CONFIGURATIONS_KEY)) {
            if (configurationName.equals(candidate.path(CONFIGURATION_NAME_KEY).asText(null))) {
                configuration = candidate;
                break;
            }
        }
        if (configuration == null) {
            throw new IllegalArgumentException(
                    "No configuration named \"" + configurationName + "\" in " + configFile);
        }

        Path workspaceFolder = configFile.toAbsolutePath().getParent().getParent();
        return fromJavaPart(configuration.path(JAVA_PART_KEY), workspaceFolder);
    }

    /**
     * Whether the configuration has a {@code java} part, so describe-target needn't propose one.
     *
     * @throws IllegalArgumentException when the file has no configuration {@code configurationName}
     */
    static boolean hasJavaPart(Path configFile, String configurationName) throws IOException {
        JsonNode root = new ObjectMapper().readTree(configFile.toFile());
        for (JsonNode candidate : root.path(CONFIGURATIONS_KEY)) {
            if (configurationName.equals(candidate.path(CONFIGURATION_NAME_KEY).asText(null))) {
                JsonNode javaPart = candidate.path(JAVA_PART_KEY);
                return !javaPart.isMissingNode() && !javaPart.isNull();
            }
        }
        throw new IllegalArgumentException("No configuration named \"" + configurationName + "\" in " + configFile);
    }

    /**
     * The keys of the configuration's {@code java} part, e.g. only {@code source} when the program wasn't built yet the
     * first time, so describe-target proposes the ones still missing. None when the part is missing or null.
     *
     * @throws IllegalArgumentException when the file has no configuration {@code configurationName}
     */
    static Set<String> javaPartKeys(Path configFile, String configurationName) throws IOException {
        JsonNode root = new ObjectMapper().readTree(configFile.toFile());
        for (JsonNode candidate : root.path(CONFIGURATIONS_KEY)) {
            if (configurationName.equals(candidate.path(CONFIGURATION_NAME_KEY).asText(null))) {
                Set<String> keys = new HashSet<>();
                candidate.path(JAVA_PART_KEY).fieldNames().forEachRemaining(keys::add);
                return keys;
            }
        }
        throw new IllegalArgumentException("No configuration named \"" + configurationName + "\" in " + configFile);
    }

    /** The source folders and classpath of a {@code java} part, e.g. the one of a {@code record} request. */
    public static RecordingConfigurationJavaPart fromJavaPart(JsonNode javaPart, Path workspaceFolder) {
        List<Path> sourceFolders = textList(javaPart.path(SOURCE_KEY), SOURCE_KEY).stream()
                .map(folder -> resolve(folder, workspaceFolder))
                .toList();
        List<Path> classpath = textList(javaPart.path(CLASSPATH_KEY), CLASSPATH_KEY).stream()
                // An entry may itself hold several paths, as on the command line
                .flatMap(entry -> Arrays.stream(entry.split(File.pathSeparator)))
                .filter(entry -> !entry.isBlank())
                .map(entry -> resolve(entry, workspaceFolder))
                .toList();
        return new RecordingConfigurationJavaPart(sourceFolders, classpath);
    }

    /** A string or a list of strings, without blank ones; a missing key gives none. */
    public static List<String> textList(JsonNode value, String key) {
        List<JsonNode> items = new ArrayList<>();
        if (value.isArray()) {
            value.forEach(items::add);
        } else if (!value.isMissingNode() && !value.isNull()) {
            items.add(value);
        }
        List<String> texts = new ArrayList<>();
        for (JsonNode item : items) {
            if (!item.isTextual()) {
                throw new IllegalArgumentException(
                        "\"" + JAVA_PART_KEY + "." + key + "\" must be a path or a list of paths, got " + item);
            }
            if (!item.asText().isBlank()) {
                texts.add(item.asText());
            }
        }
        return texts;
    }

    public static Path resolve(String path, Path workspaceFolder) {
        boolean isInHome = path.equals(HOME_DIRECTORY) || path.startsWith(HOME_DIRECTORY + "/")
                || path.startsWith(HOME_DIRECTORY + File.separator);
        String expanded = isInHome ? System.getProperty("user.home") + path.substring(HOME_DIRECTORY.length()) : path;
        return workspaceFolder.resolve(expanded).normalize();
    }
}
