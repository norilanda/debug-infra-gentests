package cz.cuni.mff.d3s.autodebugger.instrumentor.java;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DiSLCompilerRunnerClasspathTest {

  @TempDir
  Path lib;

  private final String originalClasspath = System.getProperty("java.class.path");

  @AfterEach
  void restoreClasspath() {
    System.setProperty("java.class.path", originalClasspath);
  }

  @Test
  void findsAProjectJarOnTheRunnerClasspathByItsExactName() throws Exception {
    Path modelCommon = Files.createFile(lib.resolve("model-common-1.0-SNAPSHOT.jar"));
    Files.createFile(lib.resolve("model-java-1.0-SNAPSHOT.jar"));
    System.setProperty("java.class.path", String.join(File.pathSeparator,
        lib.resolve("other.jar").toString(), lib.resolve("model-java-1.0-SNAPSHOT.jar").toString(),
        modelCommon.toString()));

    assertEquals(Optional.of(modelCommon.toFile()),
        DiSLCompiler.findOnRunnerClasspath("model-common-1.0-SNAPSHOT.jar"));
    // Listed but not on disk
    assertTrue(DiSLCompiler.findOnRunnerClasspath("other.jar").isEmpty());
    assertTrue(DiSLCompiler.findOnRunnerClasspath("test-generator-common-1.0-SNAPSHOT.jar").isEmpty());
  }
}
