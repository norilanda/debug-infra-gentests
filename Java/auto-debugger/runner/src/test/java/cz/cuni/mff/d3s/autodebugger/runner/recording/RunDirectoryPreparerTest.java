package cz.cuni.mff.d3s.autodebugger.runner.recording;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RunDirectoryPreparerTest {

    static final String EARLIER_RUN_JSON = "{ \"schemaVersion\": 1, \"targets\": [], \"status\": \"ok\" }";
    static final String EARLIER_REQUEST_JSON = "{ \"schemaVersion\": 1, \"targets\": [], \"baseDir\": \"/w\" }";

    @TempDir
    Path folder;

    @Test
    void createsAMissingDirectory() throws Exception {
        Path runDirectory = folder.resolve("runs/calc");

        RunDirectoryPreparer.createOrEmpty(runDirectory);

        assertTrue(isEmptyDirectory(runDirectory));
    }

    @Test
    void keepsAnEmptyDirectory() throws Exception {
        RunDirectoryPreparer.createOrEmpty(folder);

        assertTrue(isEmptyDirectory(folder));
    }

    @Test
    void emptiesAnEarlierRun() throws Exception {
        Files.writeString(folder.resolve("run.json"), EARLIER_RUN_JSON);
        Files.createDirectories(folder.resolve("traces")).resolve("calls-1.ser").toFile().createNewFile();

        RunDirectoryPreparer.createOrEmpty(folder);

        assertTrue(isEmptyDirectory(folder));
    }

    @Test
    void emptiesACancelledRunThatHasOnlyItsRequest() throws Exception {
        Files.writeString(folder.resolve("request.json"), EARLIER_REQUEST_JSON);
        Files.writeString(folder.resolve("CalculatorTest.java"), "class CalculatorTest {}");

        RunDirectoryPreparer.createOrEmpty(folder);

        assertTrue(isEmptyDirectory(folder));
    }

    @Test
    void refusesAnUnrelatedFolderOrAFileAndChangesNothing() throws Exception {
        Path notes = Files.writeString(folder.resolve("notes.txt"), "keep me");
        // Named like the run files, but not files of a recording
        Files.writeString(folder.resolve("request.json"), "{ \"url\": \"https://example.com\" }");
        Files.writeString(folder.resolve("run.json"), "not json");

        assertThrows(IllegalArgumentException.class, () -> RunDirectoryPreparer.createOrEmpty(folder));
        assertThrows(IllegalArgumentException.class, () -> RunDirectoryPreparer.createOrEmpty(notes));

        assertEquals("keep me", Files.readString(notes));
    }

    private static boolean isEmptyDirectory(Path directory) throws Exception {
        try (Stream<Path> entries = Files.list(directory)) {
            return entries.findAny().isEmpty();
        }
    }
}
