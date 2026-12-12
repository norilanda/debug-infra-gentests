package cz.cuni.mff.d3s.autodebugger.runner.export;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;

/**
 * The classpath the generated tests need (application jar and extra entries), stored in the run directory by the full
 * run so that {@code run-tests} can compile and run tests from the run directory alone. Private to the Java backend,
 * not part of the contract.
 */
public final class TestClasspathFile {

    public static final String FILE_NAME = "java-test-classpath.json";

    private static final ObjectMapper MAPPER = new ObjectMapper().enable(SerializationFeature.INDENT_OUTPUT);

    private TestClasspathFile() {}

    /** Writes the entries as absolute paths, so the file stays valid when run-tests starts in another directory. */
    public static Path write(Path runDirectory, List<Path> classpathEntries) throws IOException {
        Files.createDirectories(runDirectory);
        ObjectNode root = MAPPER.createObjectNode();
        var classpathArray = root.putArray("classpath");
        for (Path entry : classpathEntries) {
            classpathArray.add(entry.toAbsolutePath().normalize().toString());
        }

        Path target = runDirectory.resolve(FILE_NAME);
        Path temp = runDirectory.resolve(FILE_NAME + ".tmp");
        MAPPER.writeValue(temp.toFile(), root);
        Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        return target;
    }

    public static List<Path> read(Path runDirectory) throws IOException {
        Path file = runDirectory.resolve(FILE_NAME);
        if (!Files.exists(file)) {
            throw new IOException("No " + FILE_NAME + " in " + runDirectory
                    + ": the run was recorded by an older version of the runner, record it again");
        }
        List<Path> entries = new ArrayList<>();
        for (JsonNode entry : MAPPER.readTree(file.toFile()).path("classpath")) {
            entries.add(Path.of(entry.asText()));
        }
        return entries;
    }
}
