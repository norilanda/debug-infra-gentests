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
 * Writes tests.json, the generated tests and the calls each one reproduces, into the run's output directory.
 * The file is written to a temporary file first and then moved into place, so readers never see a partial file.
 */
public final class TestsJsonWriter {

    public static final String FILE_NAME = "tests.json";
    public static final String RESULTS_FILE_NAME = "results.json";
    public static final int SCHEMA_VERSION = 1;

    private static final ObjectMapper MAPPER = new ObjectMapper().enable(SerializationFeature.INDENT_OUTPUT);

    /**
     * One test of tests.json.
     *
     * @param testId      {@code <class name>#<method>}, with {@code $} before a nested class, which JUnit's
     *                    {@code --select-method} takes as it is
     * @param file        the test file, relative to the run directory with {@code /} between folders
     * @param line        line of the test method's name, counted from 1
     * @param callIndices the calls the test reproduces, ascending; empty for a synthetic test
     */
    public record TestEntry(String testId, String name, String group, String file, int line,
                            List<Integer> callIndices) {}

    private TestsJsonWriter() {}

    public static Path write(Path outputDirectory, List<TestEntry> tests) throws IOException {
        Files.createDirectories(outputDirectory);
        Path target = outputDirectory.resolve(FILE_NAME);
        Path temp = outputDirectory.resolve(FILE_NAME + ".tmp");
        MAPPER.writeValue(temp.toFile(), toJson(tests));
        // Results of earlier tests go first: a new test with an old testId must not show the old test's result
        Files.deleteIfExists(outputDirectory.resolve(RESULTS_FILE_NAME));
        Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        return target;
    }

    static ObjectNode toJson(List<TestEntry> tests) {
        ObjectNode root = MAPPER.createObjectNode();
        root.put("schemaVersion", SCHEMA_VERSION);
        var testArray = root.putArray("tests");
        for (TestEntry test : tests) {
            ObjectNode testNode = testArray.addObject();
            testNode.put("testId", test.testId());
            testNode.put("name", test.name());
            testNode.put("group", test.group());
            testNode.putObject("location").put("file", test.file()).put("line", test.line());
            var callIndices = testNode.putArray("callIndices");
            test.callIndices().forEach(callIndices::add);
        }
        return root;
    }
}
