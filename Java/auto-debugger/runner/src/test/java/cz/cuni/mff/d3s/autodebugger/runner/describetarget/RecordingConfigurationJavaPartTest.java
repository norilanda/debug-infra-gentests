package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RecordingConfigurationJavaPartTest {

    @TempDir
    Path workspace;

    @Test
    void resolvesPathsAgainstTheFolderThatHoldsVscode() throws Exception {
        Path config = writeConfig("""
                "java": { "source": "src", "classpath": ["lib/a.jar", "/abs/b.jar"] }""");

        RecordingConfigurationJavaPart part = RecordingConfigurationJavaPart.read(config, "calc");

        assertEquals(List.of(workspace.resolve("src")), part.sourceFolders());
        assertEquals(List.of(workspace.resolve("lib/a.jar"), workspace.resolve("/abs/b.jar")), part.classpath());
    }

    @Test
    void splitsAClasspathEntryWithSeveralPathsAndExpandsHome() throws Exception {
        String entry = "a.jar" + File.pathSeparator + "~/b.jar";
        Path config = writeConfig("\"java\": { \"classpath\": \"" + entry + "\" }");

        RecordingConfigurationJavaPart part = RecordingConfigurationJavaPart.read(config, "calc");

        assertEquals(List.of(workspace.resolve("a.jar"), Path.of(System.getProperty("user.home"), "b.jar")),
                part.classpath());
    }

    @Test
    void noJavaPartGivesNoPaths() throws Exception {
        RecordingConfigurationJavaPart part = RecordingConfigurationJavaPart.read(writeConfig(null), "calc");

        assertTrue(part.sourceFolders().isEmpty() && part.classpath().isEmpty());
    }

    @Test
    void refusesAnUnknownConfigurationAndAPathThatIsNotText() throws Exception {
        Path config = writeConfig("\"java\": { \"source\": [5] }");

        assertThrows(IllegalArgumentException.class, () -> RecordingConfigurationJavaPart.read(config, "other"));
        assertThrows(IllegalArgumentException.class, () -> RecordingConfigurationJavaPart.read(config, "calc"));
    }

    /** A file with one configuration, {@code calc}, with {@code extraKey} (e.g. its java part) added. */
    private Path writeConfig(String extraKey) throws Exception {
        String configuration = "{ \"name\": \"calc\", \"language\": \"java\", \"targets\": []"
                + (extraKey == null ? "" : ", " + extraKey) + " }";
        Path config = workspace.resolve(".vscode/auto-debugger.json");
        Files.createDirectories(config.getParent());
        return Files.writeString(config, "{ \"configurations\": [" + configuration + "] }");
    }
}
