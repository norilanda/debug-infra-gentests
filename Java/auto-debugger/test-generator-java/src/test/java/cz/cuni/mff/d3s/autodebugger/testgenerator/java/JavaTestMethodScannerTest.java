package cz.cuni.mff.d3s.autodebugger.testgenerator.java;

import cz.cuni.mff.d3s.autodebugger.testgenerator.java.JavaTestMethodScanner.TestMethod;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class JavaTestMethodScannerTest {

    @Test
    void listsTestMethodsWithClassAndLineInFileOrder() {
        String source = """
                package com.example;

                import org.junit.jupiter.api.Test;

                public class CalculatorTest {
                    private Calculator calculator;

                    @Test
                    void testAdd_Scenario2() {
                        var result = calculator.add(3, 4);
                    }

                    void helper() {}

                    @Test
                    void testAdd_Scenario1() {}
                }
                """;

        assertEquals(List.of(
                new TestMethod("com.example.CalculatorTest", "testAdd_Scenario2", 9),
                new TestMethod("com.example.CalculatorTest", "testAdd_Scenario1", 16)),
                JavaTestMethodScanner.scan(source));
    }

    @Test
    void linePointsAtTheMethodNameNotTheAnnotation() {
        String source = """
                class T {
                    @Test
                    @DisplayName("adds")
                    void adds() {}
                }
                """;

        assertEquals(4, JavaTestMethodScanner.scan(source).get(0).line());
    }

    @Test
    void namesNestedClassesTheWayJUnitSelectsThem() {
        String source = """
                package p;
                class Outer {
                    @org.junit.jupiter.api.Test void a() {}
                    @Nested class Inner {
                        @Test void b() {}
                    }
                }
                """;

        assertEquals(List.of("p.Outer", "p.Outer$Inner"),
                JavaTestMethodScanner.scan(source).stream().map(TestMethod::className).toList());
    }

    @Test
    void classWithoutPackageAndWithoutTests() {
        assertEquals(List.of(), JavaTestMethodScanner.scan("class T { void a() {} }"));
    }

    @Test
    void rejectsSourceThatDoesNotParse() {
        assertThrows(IllegalArgumentException.class, () -> JavaTestMethodScanner.scan("class T { void a( }"));
    }
}
