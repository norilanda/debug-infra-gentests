package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.util.List;
import java.util.Map;
import java.util.jar.Attributes;
import java.util.jar.JarEntry;
import java.util.jar.JarOutputStream;
import java.util.jar.Manifest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RecordingOptionsSuggesterTest {

    private static final String CALCULATOR = "com.example.Calculator";
    private static final String CALCULATOR_ENTRY = "com/example/Calculator.class";

    @TempDir
    Path workspace;

    @Test
    void proposesTheSourceFolderAndTheRunnableJarWithTheClassRelativeToTheWorkspaceFolder() throws Exception {
        writeJar(workspace.resolve("calc/build/libs/calc.jar"), true, CALCULATOR_ENTRY);
        writeJar(workspace.resolve("calc/libs/other.jar"), true, "com/other/Other.class");

        var suggested = RecordingOptionsSuggester.suggest(workspace, workspace.resolve("calc/src"), CALCULATOR);

        assertEquals(Map.of("source", "calc/src", "jar", "calc/build/libs/calc.jar"), suggested.options());
        assertEquals(List.of(), suggested.notes());
    }

    @Test
    void findsTheJarOfANestedClass() throws Exception {
        writeJar(workspace.resolve("app.jar"), true, "com/example/Outer$Inner.class");

        var suggested = RecordingOptionsSuggester.suggest(workspace, workspace.resolve("src"),
                "com.example.Outer$Inner");

        assertEquals("app.jar", suggested.options().get("jar"));
    }

    @Test
    void saysWhatToDoWhenNoJarHasTheClassAndSkipsHiddenFolders() throws Exception {
        writeJar(workspace.resolve(".gradle/caches/calc.jar"), true, CALCULATOR_ENTRY);
        Files.writeString(workspace.resolve("broken.jar"), "not a jar");

        var suggested = RecordingOptionsSuggester.suggest(workspace, workspace.resolve("src"), CALCULATOR);

        assertEquals(Map.of("source", "src"), suggested.options());
        assertEquals(List.of("No jar in the workspace folder contains com.example.Calculator: build the program, then"
                + " set \"jar\" to its jar"), suggested.notes());
    }

    @Test
    void prefersARunnableJarThenTheOneNearestTheSourceFolderAndNotesTheChoice() throws Exception {
        writeJar(workspace.resolve("calc/build/classes.jar"), false, CALCULATOR_ENTRY);
        writeJar(workspace.resolve("other/calc.jar"), true, CALCULATOR_ENTRY);
        writeJar(workspace.resolve("calc/build/libs/calc.jar"), true, CALCULATOR_ENTRY);

        var suggested = RecordingOptionsSuggester.suggest(workspace, workspace.resolve("calc/src"), CALCULATOR);

        assertEquals("calc/build/libs/calc.jar", suggested.options().get("jar"));
        assertEquals(List.of("3 jars contain com.example.Calculator; chose calc/build/libs/calc.jar. Change \"jar\""
                + " if it is the wrong one"), suggested.notes());
    }

    @Test
    void choosesTheNewestOfJarsAsNearAsEachOther() throws Exception {
        Path older = writeJar(workspace.resolve("calc/old.jar"), true, CALCULATOR_ENTRY);
        writeJar(workspace.resolve("calc/new.jar"), true, CALCULATOR_ENTRY);
        Files.setLastModifiedTime(older, FileTime.fromMillis(0));

        var suggested = RecordingOptionsSuggester.suggest(workspace, workspace.resolve("calc/src"), CALCULATOR);

        assertEquals("calc/new.jar", suggested.options().get("jar"));
    }

    @Test
    void notesAJarThatCantBeStartedWithJavaJar() throws Exception {
        writeJar(workspace.resolve("classes.jar"), false, CALCULATOR_ENTRY);

        var suggested = RecordingOptionsSuggester.suggest(workspace, workspace.resolve("src"), CALCULATOR);

        assertEquals("classes.jar", suggested.options().get("jar"));
        assertTrue(suggested.notes().get(0).startsWith("classes.jar has no Main-Class in its manifest"),
                suggested.notes().toString());
    }

    @Test
    void saysWhenTheSearchStoppedBeforeFindingAJar() throws Exception {
        for (int i = 0; i <= 500; i++) {
            writeJar(workspace.resolve("libs/lib" + i + ".jar"), false, "com/other/Other.class");
        }

        var suggested = RecordingOptionsSuggester.suggest(workspace, workspace.resolve("app/src"), CALCULATOR);

        assertEquals(Map.of("source", "app/src"), suggested.options());
        assertTrue(suggested.notes().get(0).startsWith("The search for jars stopped after 500 jars"),
                suggested.notes().toString());
    }

    @Test
    void keepsAPathOutsideTheWorkspaceFolderAbsolute() {
        Path outside = workspace.getParent().resolve("elsewhere/src");

        assertEquals(outside.toString(), RecordingOptionsSuggester.relativeToWorkspace(workspace, outside));
        assertEquals(".", RecordingOptionsSuggester.relativeToWorkspace(workspace, workspace));
    }

    static Path writeJar(Path path, boolean runnable, String... entries) throws Exception {
        Files.createDirectories(path.getParent());
        Manifest manifest = new Manifest();
        manifest.getMainAttributes().put(Attributes.Name.MANIFEST_VERSION, "1.0");
        if (runnable) {
            manifest.getMainAttributes().put(Attributes.Name.MAIN_CLASS, "com.example.Main");
        }
        try (OutputStream file = Files.newOutputStream(path);
             JarOutputStream jar = new JarOutputStream(file, manifest)) {
            for (String entry : entries) {
                jar.putNextEntry(new JarEntry(entry));
                jar.closeEntry();
            }
        }
        return path;
    }
}
