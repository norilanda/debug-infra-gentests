package cz.cuni.mff.d3s.autodebugger.runner.factories;

import cz.cuni.mff.d3s.autodebugger.model.common.RunConfiguration;
import cz.cuni.mff.d3s.autodebugger.model.common.TargetLanguage;
import cz.cuni.mff.d3s.autodebugger.model.java.JavaRunConfiguration;
import cz.cuni.mff.d3s.autodebugger.testrunner.common.TestRunner;
import cz.cuni.mff.d3s.autodebugger.testrunner.java.JUnitTestRunner;
import cz.cuni.mff.d3s.autodebugger.testrunner.common.TestRunnerConfiguration;
import lombok.extern.slf4j.Slf4j;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

@Slf4j
public class TestRunnerFactory {

    public static TestRunner createTestRunner(RunConfiguration runConfiguration) {
        TargetLanguage language = runConfiguration.getLanguage();
        if (language == TargetLanguage.JAVA) {
            return createJavaTestRunner(runConfiguration);
        }

        throw new IllegalArgumentException("Unsupported language: " + language);
    }

    private static TestRunner createJavaTestRunner(RunConfiguration runConfiguration) {
        log.info("Creating Java test runner");

        if (runConfiguration instanceof JavaRunConfiguration javaRunConfiguration) {
            try {
                JUnitTestRunner testRunner = new JUnitTestRunner();

                // Build classpath for test compilation and execution
                TestRunnerConfiguration.TestRunnerConfigurationBuilder configBuilder = TestRunnerConfiguration.builder()
                        .workingDirectory(javaRunConfiguration.getOutputDirectory());

                testClasspathEntries(javaRunConfiguration).forEach(configBuilder::classpathEntry);

                TestRunnerConfiguration config = configBuilder.build();
                testRunner.configure(config);
                log.info("Successfully created Java test runner with {} classpath entries",
                        config.getClasspathEntries().size());
                return testRunner;
            } catch (Exception e) {
                log.error("Failed to create Java test runner", e);
                throw new RuntimeException("Failed to create test runner", e);
            }
        }

        throw new IllegalArgumentException("Expected JavaRunConfiguration, got: " + runConfiguration.getClass().getSimpleName());
    }

    /**
     * The classpath the generated tests are compiled and run with. Also stored in the run directory for
     * {@code run-tests}, so both run the tests against the same classes.
     */
    public static List<Path> testClasspathEntries(JavaRunConfiguration javaRunConfiguration) {
        List<Path> entries = new ArrayList<>();

        // Add application JAR to classpath so tests can reference application classes
        entries.add(javaRunConfiguration.getApplicationPath());
        log.info("Added application JAR to test classpath: {}", javaRunConfiguration.getApplicationPath());

        // Add additional classpath entries from the run configuration (skip empty entries)
        if (javaRunConfiguration.getClasspathEntries() != null) {
            for (var classpathEntry : javaRunConfiguration.getClasspathEntries()) {
                // Skip empty or whitespace-only classpath entries
                if (classpathEntry != null && !classpathEntry.toString().trim().isEmpty()) {
                    entries.add(classpathEntry);
                    log.info("Added classpath entry to test classpath: {}", classpathEntry);
                } else {
                    log.debug("Skipped empty classpath entry");
                }
            }
        }
        return entries;
    }
}
