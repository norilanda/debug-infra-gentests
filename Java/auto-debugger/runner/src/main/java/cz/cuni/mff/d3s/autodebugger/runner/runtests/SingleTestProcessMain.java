package cz.cuni.mff.d3s.autodebugger.runner.runtests;

import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.runner.export.ResultsJsonWriter.ResultEntry;
import cz.cuni.mff.d3s.autodebugger.runner.export.TestResultConverter;
import cz.cuni.mff.d3s.autodebugger.testrunner.common.TestResult;
import cz.cuni.mff.d3s.autodebugger.testrunner.java.AutoDebuggerTestExecutionListener;
import org.junit.platform.engine.discovery.DiscoverySelectors;
import org.junit.platform.launcher.LauncherDiscoveryRequest;
import org.junit.platform.launcher.core.LauncherDiscoveryRequestBuilder;
import org.junit.platform.launcher.core.LauncherFactory;

import java.nio.file.Path;
import java.util.List;

/**
 * Runs one test method in its own JVM, started by {@link IsolatedTestRunner}, and writes its result as JSON to the
 * given file. A crash or a hang then costs only this test's result.
 *
 * <p>Arguments: {@code <test class> <test method> <result file>}. The compiled tests and the application must be on
 * the classpath.
 */
public final class SingleTestProcessMain {

    private SingleTestProcessMain() {}

    public static void main(String[] args) throws Exception {
        String className = args[0];
        String methodName = args[1];
        Path resultFile = Path.of(args[2]);

        // selectMethod runs exactly this method, unlike name filters that match every test containing the name
        LauncherDiscoveryRequest request = LauncherDiscoveryRequestBuilder.request()
                .selectors(DiscoverySelectors.selectMethod(className, methodName))
                .build();
        var listener = new AutoDebuggerTestExecutionListener();
        LauncherFactory.create().execute(request, listener);

        ResultEntry result = toResult(className, methodName, listener);
        new ObjectMapper().writeValue(resultFile.toFile(), result);
        // Threads the test left running would otherwise keep this JVM alive until the timeout
        System.exit(0);
    }

    static ResultEntry toResult(String className, String methodName, AutoDebuggerTestExecutionListener listener) {
        List<TestResult> results = listener.getTestResults();
        if (!results.isEmpty()) {
            return TestResultConverter.toResultEntry(results.get(results.size() - 1));
        }

        // No result: e.g. the class doesn't load, a @BeforeAll threw, or the method doesn't exist
        List<String> containerFailures = listener.getContainerFailureMessages();
        String message = containerFailures.isEmpty()
                ? "JUnit found no test method " + methodName + " in " + className
                : String.join("\n", containerFailures);
        return new ResultEntry(className + "#" + methodName, "error", 0, message, null);
    }
}
