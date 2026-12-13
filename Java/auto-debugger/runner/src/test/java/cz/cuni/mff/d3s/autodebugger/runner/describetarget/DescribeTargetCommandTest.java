package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static cz.cuni.mff.d3s.autodebugger.runner.describetarget.TargetDescriberTest.exampleFile;
import static cz.cuni.mff.d3s.autodebugger.runner.describetarget.TargetDescriberTest.lineOf;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DescribeTargetCommandTest {

    @TempDir
    Path tempDir;

    private final ByteArrayOutputStream stdout = new ByteArrayOutputStream();

    @Test
    void printsTargetDescriptionWithExitCode0() throws Exception {
        Path file = exampleFile("Calculator.java");

        int exitCode = describe("--file", file.toString(), "--line", String.valueOf(lineOf(file, "return a + b;")));

        assertEquals(DescribeTargetCommand.EXIT_DESCRIPTION, exitCode);
        JsonNode document = new ObjectMapper().readTree(stdoutText());
        assertEquals(1, document.get("schemaVersion").asInt());
        assertEquals("com.example.Calculator.add(int,int)", document.get("signature").asText());
        assertEquals(file.toString(), document.at("/location/file").asText());
        JsonNode argument = document.at("/capturable/0");
        assertEquals("argument", argument.get("kind").asText());
        assertFalse(argument.has("static"));
        JsonNode field = document.at("/capturable/2");
        assertEquals("field", field.get("kind").asText());
        assertFalse(field.get("static").asBoolean());
        assertEquals("String", document.at("/typeNames/java.lang.String").asText());
        // Kept for the full run's options, but the contract has no key for them
        assertFalse(document.has("isStatic") || document.has("isVoid"));
    }

    @Test
    void printsErrorDocumentWithExitCode1() throws Exception {
        Path file = exampleFile("BaseCalculator.java");

        int exitCode = describe("--file", file.toString(), "--line", String.valueOf(lineOf(file, "private int secret;")));

        assertEquals(DescribeTargetCommand.EXIT_ERROR_DOCUMENT, exitCode);
        JsonNode document = new ObjectMapper().readTree(stdoutText());
        assertEquals(1, document.get("schemaVersion").asInt());
        assertEquals("noTarget", document.at("/error/kind").asText());
        assertTrue(document.at("/error/message").asText().contains("BaseCalculator.java"));
    }

    @Test
    void missingFileFolderOrEmptyPathFailsWithExitCode2AndNothingOnStdout() {
        assertEquals(DescribeTargetCommand.EXIT_FAILURE,
                describe("--file", tempDir.resolve("Missing.java").toString(), "--line", "1"));
        assertEquals(DescribeTargetCommand.EXIT_FAILURE, describe("--file", tempDir.toString(), "--line", "1"));
        assertEquals(DescribeTargetCommand.EXIT_FAILURE, describe("--file", "", "--line", "1"));
        assertEquals("", stdoutText());
    }

    @Test
    void fileThatDoesntParseFailsWithExitCode2() throws Exception {
        Path broken = Files.writeString(tempDir.resolve("Broken.java"), "public class Broken { void m( }");

        assertEquals(DescribeTargetCommand.EXIT_FAILURE, describe("--file", broken.toString(), "--line", "1"));
        assertEquals("", stdoutText());
    }

    @Test
    void missingLineOptionFailsWithExitCode2() {
        assertEquals(DescribeTargetCommand.EXIT_FAILURE,
                describe("--file", exampleFile("Calculator.java").toString()));
        assertEquals("", stdoutText());
    }

    @Test
    void lineBelowOneFailsWithExitCode2() {
        assertEquals(DescribeTargetCommand.EXIT_FAILURE,
                describe("--file", exampleFile("Calculator.java").toString(), "--line", "0"));
    }

    @Test
    void configurationGivesSourceFoldersRelativeToWorkspaceFolder() throws Exception {
        Path workspace = tempDir.resolve("workspace");
        Path file = writeFile(workspace.resolve("app/src/com/a/A.java"),
                "package com.a;\npublic class A {\n  void use(com.b.B b) {}\n}\n");
        writeFile(workspace.resolve("lib/src/com/b/B.java"), "package com.b;\npublic class B {}\n");
        Path config = writeFile(workspace.resolve(".vscode/auto-debugger.json"), """
                { "configurations": [
                    { "name": "other", "language": "java", "targets": [] },
                    { "name": "app", "language": "java", "targets": [],
                      "java": { "source": ["app/src", "lib/src"], "classpath": [] } } ] }
                """);

        assertEquals(DescribeTargetCommand.EXIT_ERROR_DOCUMENT, describe("--file", file.toString(), "--line", "3"));
        stdout.reset();
        int exitCode = describe("--file", file.toString(), "--line", "3",
                "--config", config.toString(), "--configuration", "app");

        assertEquals(DescribeTargetCommand.EXIT_DESCRIPTION, exitCode);
        assertEquals("com.b.B", new ObjectMapper().readTree(stdoutText()).at("/capturable/0/type").asText());
    }

    @Test
    void proposesTheJavaKeysAConfigurationLacks() throws Exception {
        Path workspace = tempDir.resolve("workspace");
        Path file = writeFile(workspace.resolve("app/src/com/a/A.java"),
                "package com.a;\npublic class A {\n  int twice(int x) { return 2 * x; }\n}\n");
        RecordingOptionsSuggesterTest.writeJar(workspace.resolve("app/build/libs/app.jar"), true, "com/a/A.class");
        Path config = writeFile(workspace.resolve(".vscode/auto-debugger.json"), """
                { "configurations": [
                    { "name": "bare", "language": "java", "targets": [] },
                    { "name": "unbuilt", "language": "java", "targets": [], "java": { "source": "app/src" } },
                    { "name": "set", "language": "java", "targets": [],
                      "java": { "source": "app/src", "jar": "app.jar" } } ] }
                """);

        JsonNode noConfiguration = describeJson("--file", file.toString(), "--line", "3",
                "--workspace-folder", workspace.toString());
        JsonNode withoutJavaPart = describeJson("--file", file.toString(), "--line", "3",
                "--config", config.toString(), "--configuration", "bare");
        JsonNode withoutJar = describeJson("--file", file.toString(), "--line", "3",
                "--config", config.toString(), "--configuration", "unbuilt");
        JsonNode withJavaPart = describeJson("--file", file.toString(), "--line", "3",
                "--config", config.toString(), "--configuration", "set");

        JsonNode expected = new ObjectMapper().readTree("{ \"source\": \"app/src\", \"jar\": \"app/build/libs/app.jar\" }");
        assertEquals(expected, noConfiguration.get("suggestedOptions"));
        assertFalse(noConfiguration.has("suggestedOptionsNotes"));
        assertEquals(expected, withoutJavaPart.get("suggestedOptions"));
        assertEquals(new ObjectMapper().readTree("{ \"jar\": \"app/build/libs/app.jar\" }"),
                withoutJar.get("suggestedOptions"));
        assertFalse(withJavaPart.has("suggestedOptions"));
    }

    @Test
    void configWithoutConfigurationFailsWithExitCode2() throws Exception {
        Path file = exampleFile("Calculator.java");
        Path config = writeFile(tempDir.resolve(".vscode/auto-debugger.json"), "{ \"configurations\": [] }");

        assertEquals(DescribeTargetCommand.EXIT_FAILURE,
                describe("--file", file.toString(), "--line", "1", "--config", config.toString()));
        assertEquals("", stdoutText());
    }

    private static Path writeFile(Path path, String content) throws Exception {
        Files.createDirectories(path.getParent());
        return Files.writeString(path, content);
    }

    private JsonNode describeJson(String... args) throws Exception {
        stdout.reset();
        assertEquals(DescribeTargetCommand.EXIT_DESCRIPTION, describe(args));
        return new ObjectMapper().readTree(stdoutText());
    }

    private int describe(String... args) {
        return DescribeTargetCommand.execute(args, new PrintStream(stdout, true, StandardCharsets.UTF_8));
    }

    private String stdoutText() {
        return stdout.toString(StandardCharsets.UTF_8);
    }
}
