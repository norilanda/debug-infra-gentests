package cz.cuni.mff.d3s.autodebugger.testgenerator.java;

import com.github.javaparser.JavaParser;
import com.github.javaparser.ParseResult;
import com.github.javaparser.ParserConfiguration;
import com.github.javaparser.ast.CompilationUnit;
import com.github.javaparser.ast.body.ClassOrInterfaceDeclaration;
import com.github.javaparser.ast.body.MethodDeclaration;
import com.github.javaparser.ast.body.TypeDeclaration;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Lists the test methods of a generated Java test file, whichever generator wrote it, so the exporter names the tests
 * that were actually written rather than the ones a generator meant to write.
 */
public final class JavaTestMethodScanner {

    private static final Set<String> TEST_ANNOTATIONS = Set.of("Test", "org.junit.jupiter.api.Test", "org.junit.Test");

    /**
     * One test method.
     *
     * @param className  full class name with {@code $} before a nested class, e.g. {@code com.example.Outer$Inner}:
     *                   JUnit finds the class by this name, not by {@code Outer.Inner}
     * @param methodName the method's name
     * @param line       line of the method's name, counted from 1
     */
    public record TestMethod(String className, String methodName, int line) {}

    private JavaTestMethodScanner() {}

    /** The test methods in the file, in the order they appear. */
    public static List<TestMethod> scan(Path testFile) throws IOException {
        return scan(Files.readString(testFile));
    }

    static List<TestMethod> scan(String source) {
        var parser = new JavaParser(
                new ParserConfiguration().setLanguageLevel(ParserConfiguration.LanguageLevel.JAVA_21));
        ParseResult<CompilationUnit> parsed = parser.parse(source);
        if (!parsed.isSuccessful() || parsed.getResult().isEmpty()) {
            throw new IllegalArgumentException("Test file doesn't parse: " + parsed.getProblems());
        }

        CompilationUnit unit = parsed.getResult().get();
        String packagePrefix = unit.getPackageDeclaration().map(p -> p.getNameAsString() + ".").orElse("");

        var testMethods = new ArrayList<TestMethod>();
        for (TypeDeclaration<?> type : unit.getTypes()) {
            collectTestMethods(type, packagePrefix + type.getNameAsString(), testMethods);
        }
        return testMethods;
    }

    private static void collectTestMethods(TypeDeclaration<?> type, String junitClassName,
                                           List<TestMethod> testMethods) {
        for (var member : type.getMembers()) {
            if ((member instanceof MethodDeclaration method) && isTest(method)) {
                int line = method.getName().getBegin().map(position -> position.line).orElse(1);
                testMethods.add(new TestMethod(junitClassName, method.getNameAsString(), line));
            } else if (member instanceof ClassOrInterfaceDeclaration nested) {
                collectTestMethods(nested, junitClassName + "$" + nested.getNameAsString(), testMethods);
            }
        }
    }

    private static boolean isTest(MethodDeclaration method) {
        return method.getAnnotations().stream().anyMatch(a -> TEST_ANNOTATIONS.contains(a.getNameAsString()));
    }
}
