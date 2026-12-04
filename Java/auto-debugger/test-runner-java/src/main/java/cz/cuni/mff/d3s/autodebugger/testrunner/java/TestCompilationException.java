package cz.cuni.mff.d3s.autodebugger.testrunner.java;

/**
 * The compiler rejected a test file. The message holds the compiler output, so it can be shown to the user.
 */
public class TestCompilationException extends RuntimeException {
    public TestCompilationException(String message) {
        super(message);
    }
}
