package cz.cuni.mff.d3s.autodebugger.runner.recording;

import javax.tools.ToolProvider;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.jar.JarEntry;
import java.util.jar.JarOutputStream;
import java.util.stream.Stream;

/**
 * Compiles {@link #SOURCE} and packs its classes into a jar, as the application jar of a test request. The jar leaves
 * out {@code LeftOutOfJar}, so {@code Calculator$Report} can't be loaded, as with a library missing from the classpath.
 */
final class CalculatorJar {

    static final String SOURCE = """
            package com.example;

            public class Calculator {
                int total;
                static int count;

                public int add(int a, int b) { return a + b; }

                public static void reset() { count = 0; }

                public static class Display {
                    public void show(java.lang.String text) {}
                }

                public static class Report extends LeftOutOfJar {
                    public void print() {}
                }

                static { if (true) throw new IllegalStateException("initialized"); }
            }

            class LeftOutOfJar {}
            """;

    private CalculatorJar() {}

    static Path build(Path folder) throws IOException {
        Path sourceFile = folder.resolve("src/com/example/Calculator.java");
        Files.createDirectories(sourceFile.getParent());
        Files.writeString(sourceFile, SOURCE);
        Path classes = Files.createDirectories(folder.resolve("classes"));
        int exitCode = ToolProvider.getSystemJavaCompiler()
                .run(null, null, null, "-d", classes.toString(), sourceFile.toString());
        if (exitCode != 0) {
            throw new IllegalStateException("javac failed with exit code " + exitCode);
        }

        Path jar = folder.resolve("calc.jar");
        try (OutputStream out = Files.newOutputStream(jar);
             JarOutputStream jarOut = new JarOutputStream(out);
             Stream<Path> walk = Files.walk(classes)) {
            List<Path> classFiles = walk.filter(Files::isRegularFile)
                    .filter(file -> !file.getFileName().toString().equals("LeftOutOfJar.class"))
                    .toList();
            for (Path classFile : classFiles) {
                jarOut.putNextEntry(new JarEntry(classes.relativize(classFile).toString().replace('\\', '/')));
                jarOut.write(Files.readAllBytes(classFile));
                jarOut.closeEntry();
            }
        }
        return jar;
    }
}
