package cz.cuni.mff.d3s.autodebugger.runner.recording;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.runner.export.RunJsonWriter;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Stream;

/**
 * The contract's run directory rule for {@code record}: create the directory, or empty it, but only when it is empty
 * or holds an earlier run (a {@code run.json} or {@code request.json} of a recording), so a wrong path can't wipe
 * unrelated files.
 */
final class RunDirectoryPreparer {

    static final String REQUEST_FILE_NAME = "request.json";

    private RunDirectoryPreparer() {}

    /** @throws IllegalArgumentException when the path is a file or a folder that isn't a run directory */
    static void createOrEmpty(Path runDirectory) throws IOException {
        if (!Files.exists(runDirectory)) {
            Files.createDirectories(runDirectory);
            return;
        }
        if (!Files.isDirectory(runDirectory)) {
            throw new IllegalArgumentException("The run directory " + runDirectory + " is a file");
        }
        List<Path> entries;
        try (Stream<Path> list = Files.list(runDirectory)) {
            entries = list.toList();
        }
        // Checked by content, not only by name: request.json is a common file name in other folders too
        boolean holdsEarlierRun = isJsonObjectWithKeys(runDirectory.resolve(RunJsonWriter.FILE_NAME),
                "schemaVersion", "targets", "status")
                || isJsonObjectWithKeys(runDirectory.resolve(REQUEST_FILE_NAME),
                "schemaVersion", "targets", "baseDir");
        if (!entries.isEmpty() && !holdsEarlierRun) {
            throw new IllegalArgumentException("The folder " + runDirectory + " isn't empty and holds no "
                    + RunJsonWriter.FILE_NAME + " or " + REQUEST_FILE_NAME + " of a recording"
                    + ", so it isn't a run directory; nothing was changed. Choose another folder.");
        }
        for (Path entry : entries) {
            deleteRecursively(entry);
        }
    }

    private static boolean isJsonObjectWithKeys(Path file, String... keys) {
        if (!Files.isRegularFile(file)) {
            return false;
        }
        try {
            JsonNode root = new ObjectMapper().readTree(file.toFile());
            return (root != null) && root.isObject() && Arrays.stream(keys).allMatch(root::has);
        } catch (IOException e) {
            return false;
        }
    }

    private static void deleteRecursively(Path path) throws IOException {
        // Deepest first; symbolic links are deleted, not followed
        try (Stream<Path> walk = Files.walk(path)) {
            for (Path inner : walk.sorted(Comparator.reverseOrder()).toList()) {
                Files.delete(inner);
            }
        }
    }
}
