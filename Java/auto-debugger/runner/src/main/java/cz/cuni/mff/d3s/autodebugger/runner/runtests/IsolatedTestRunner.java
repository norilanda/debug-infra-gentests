package cz.cuni.mff.d3s.autodebugger.runner.runtests;

import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.runner.export.ResultsJsonWriter.ResultEntry;
import lombok.extern.slf4j.Slf4j;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * Runs each test method in a new JVM ({@link SingleTestProcessMain}) with a time limit, so a test that calls
 * {@code System.exit}, crashes the JVM or hangs still gets a result and doesn't cost the other tests theirs.
 */
@Slf4j
public class IsolatedTestRunner {

    private final List<Path> classpath;
    private final Duration timeout;

    /**
     * @param classpath the compiled tests and the application; the runner's own classpath (JUnit, the listener) is
     *                  added after them
     */
    public IsolatedTestRunner(List<Path> classpath, Duration timeout) {
        this.classpath = classpath;
        this.timeout = timeout;
    }

    public ResultEntry run(String className, String methodName) throws IOException, InterruptedException {
        String testId = className + "#" + methodName;
        Path resultFile = Files.createTempFile("auto-debugger-test-result-", ".json");
        try {
            long startNanos = System.nanoTime();

            Process process = new ProcessBuilder(command(className, methodName, resultFile)).inheritIO().start();
            boolean exited = process.waitFor(timeout.toMillis(), TimeUnit.MILLISECONDS);
            long durationMs = (System.nanoTime() - startNanos) / 1_000_000;

            if (!exited) {
                process.descendants().forEach(ProcessHandle::destroyForcibly);
                process.destroyForcibly().waitFor();
                return new ResultEntry(testId, "timeout", durationMs,
                        "Timed out after " + timeout.toSeconds() + " s", null);
            }
            if (Files.size(resultFile) == 0) {
                return new ResultEntry(testId, "error", durationMs,
                        "The test process ended with exit code " + process.exitValue()
                                + " before it reported a result, e.g. the code under test called System.exit",
                        null);
            }
            return new ObjectMapper().readValue(resultFile.toFile(), ResultEntry.class);
        } finally {
            Files.deleteIfExists(resultFile);
        }
    }

    private List<String> command(String className, String methodName, Path resultFile) {
        List<String> classpathEntries = new ArrayList<>();
        for (Path entry : classpath) {
            classpathEntries.add(entry.toAbsolutePath().toString());
        }
        classpathEntries.add(System.getProperty("java.class.path"));

        String java = Path.of(System.getProperty("java.home"), "bin", "java").toString();
        return List.of(java,
                "-cp", String.join(File.pathSeparator, classpathEntries),
                SingleTestProcessMain.class.getName(),
                className, methodName, resultFile.toString());
    }
}
