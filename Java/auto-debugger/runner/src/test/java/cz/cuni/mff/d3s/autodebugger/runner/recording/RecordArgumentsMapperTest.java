package cz.cuni.mff.d3s.autodebugger.runner.recording;

import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.model.common.TargetLanguage;
import cz.cuni.mff.d3s.autodebugger.runner.args.Arguments;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RecordArgumentsMapperTest {

    private static final String ADD = "com.example.Calculator.add(int,int)";

    @TempDir
    Path workspace;

    private Path runDirectory;

    @BeforeEach
    void buildApplicationJar() throws Exception {
        CalculatorJar.build(workspace);
        runDirectory = workspace.resolve("runs/calc");
    }

    @Test
    void mapsEveryKeyWithPathsRelativeToBaseDir() throws Exception {
        String javaPart = """
                { "jar": "calc.jar", "classpath": ["lib/a.jar", "/abs/b.jar"], "source": "src",
                  "programArgs": ["two words", "-x"], "traceMode": "temporal", "dislHome": "tools/disl" }""";
        RecordRequest request = request(ADD, "\"0:int\", \"1:int\", \"int:total\", \"static:int:count\"", javaPart);

        Arguments arguments = RecordArgumentsMapper.toArguments(request, runDirectory, "/from/environment");

        assertEquals(TargetLanguage.JAVA, arguments.language);
        assertEquals(ADD, arguments.targetMethodReference);
        assertEquals(List.of("0:int", "1:int"), arguments.targetParameters);
        assertEquals(List.of("int:total", "static:int:count"), arguments.targetFields);
        assertEquals(workspace.resolve("calc.jar").toString(), arguments.applicationJarPath);
        assertEquals(List.of(workspace.resolve("lib/a.jar").toString(), workspace.resolve("/abs/b.jar").toString()),
                arguments.classpath);
        assertEquals(workspace.resolve("src").toString(), arguments.sourceCodePath);
        assertEquals(List.of("two words", "-x"), arguments.runtimeArguments);
        assertEquals("temporal", arguments.traceMode);
        assertEquals(workspace.resolve("tools/disl").toString(), arguments.dislHomePath);
        assertEquals(runDirectory.toString(), arguments.outputDirectory);
        assertEquals("trace-based-basic", arguments.testGenerationStrategy);
    }

    @Test
    void defaultsToNoProgramArgsNaiveModeAndDislHomeFromTheEnvironment() throws Exception {
        RecordRequest request = request(ADD, "\"0:int\"", "{ \"jar\": \"calc.jar\", \"source\": \"src\" }");

        Arguments arguments = RecordArgumentsMapper.toArguments(request, runDirectory, "/opt/disl");

        assertEquals(List.of(), arguments.runtimeArguments);
        assertEquals("naive", arguments.traceMode);
        assertEquals(Path.of("/opt/disl").toAbsolutePath().toString(), arguments.dislHomePath);
        assertEquals(List.of(), arguments.classpath);
    }

    @Test
    void withoutDislHomeAnywhereUsesDislInTheHomeFolder() throws Exception {
        RecordRequest request = request(ADD, "\"0:int\"", "{ \"jar\": \"calc.jar\", \"source\": \"src\" }");

        Arguments arguments = RecordArgumentsMapper.toArguments(request, runDirectory, null);

        assertEquals(Path.of(System.getProperty("user.home"), "disl").toString(), arguments.dislHomePath);
    }

    @Test
    void readsStaticAndVoidFromTheJarWithoutInitializingTheClass() throws Exception {
        String javaPart = "{ \"jar\": \"calc.jar\", \"source\": \"src\" }";

        Arguments add = RecordArgumentsMapper.toArguments(request(ADD, "\"0:int\"", javaPart), runDirectory, null);
        Arguments reset = RecordArgumentsMapper.toArguments(
                request("com.example.Calculator.reset()", "\"static:int:count\"", javaPart), runDirectory, null);
        Arguments show = RecordArgumentsMapper.toArguments(
                request("com.example.Calculator$Display.show(java.lang.String)", "\"0:java.lang.String\"", javaPart),
                runDirectory, null);

        assertFalse(add.isStaticMethod || add.isVoidMethod);
        assertTrue(reset.isStaticMethod && reset.isVoidMethod);
        assertTrue(!show.isStaticMethod && show.isVoidMethod);
    }

    @Test
    void refusesASignatureMissingFromTheJar() {
        String javaPart = "{ \"jar\": \"calc.jar\", \"source\": \"src\" }";

        for (String signature : List.of("com.example.Calculator.add(long,int)", "com.example.Gone.run()")) {
            var e = assertThrows(IllegalArgumentException.class, () -> RecordArgumentsMapper.toArguments(
                    request(signature, "\"0:int\"", javaPart), runDirectory, null));
            assertTrue(e.getMessage().contains("doesn't contain " + signature + ": rebuild the application"),
                    e.getMessage());
        }
    }

    @Test
    void saysWhatIsWrongWhenTheJarIsMissingOrTheClassUsesAClassMissingFromTheClasspath() {
        var noJarKey = assertThrows(IllegalArgumentException.class, () -> RecordArgumentsMapper.toArguments(
                request(ADD, "\"0:int\"", "{ \"source\": \"src\" }"), runDirectory, null));
        var missingJar = assertThrows(IllegalArgumentException.class, () -> RecordArgumentsMapper.toArguments(
                request(ADD, "\"0:int\"", "{ \"jar\": \"no-such.jar\", \"source\": \"src\" }"), runDirectory, null));
        var missingSuperclass = assertThrows(IllegalArgumentException.class, () -> RecordArgumentsMapper.toArguments(
                request("com.example.Calculator$Report.print()", "\"static:int:count\"",
                        "{ \"jar\": \"calc.jar\", \"source\": \"src\" }"), runDirectory, null));

        assertEquals("The request has no \"java.jar\": add the application jar to the \"java\" part of the recording"
                + " configuration, relative to the workspace folder", noJarKey.getMessage());
        assertTrue(missingJar.getMessage().startsWith("No application jar at "), missingJar.getMessage());
        assertTrue(missingSuperclass.getMessage().contains("missing from \"java.classpath\""),
                missingSuperclass.getMessage());
    }

    @Test
    void refusesAnUnknownCaptureKeyAndAJavaPartWithoutOneJarOrOneSource() {
        String severalSources = "{ \"jar\": \"calc.jar\", \"source\": [\"src\", \"gen\"] }";

        for (RecordRequest request : List.of(
                request(ADD, "\"arg:0\"", "{ \"jar\": \"calc.jar\", \"source\": \"src\" }"),
                request(ADD, "\"0:int\"", "{ \"source\": \"src\" }"),
                request(ADD, "\"0:int\"", severalSources),
                request(ADD, "\"0:int\"", "{ \"jar\": [\"calc.jar\", \"b.jar\"], \"source\": \"src\" }"),
                request(ADD, "\"0:int\"", "{ \"jar\": \"calc.jar\", \"source\": \"src\", \"programArgs\": \"x\" }"))) {
            assertThrows(IllegalArgumentException.class,
                    () -> RecordArgumentsMapper.toArguments(request, runDirectory, null), request.toString());
        }
    }

    private RecordRequest request(String signature, String captureKeys, String javaPart) {
        String json = """
                { "schemaVersion": 1, "name": "calc", "language": "java",
                  "targets": [ { "signature": "%s", "capture": [%s] } ],
                  "baseDir": %s, "java": %s }"""
                .formatted(signature, captureKeys, quoted(workspace.toString()), javaPart);
        try {
            return RecordRequest.fromJson(new ObjectMapper().readTree(json));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    static String quoted(String text) {
        try {
            return new ObjectMapper().writeValueAsString(text);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
