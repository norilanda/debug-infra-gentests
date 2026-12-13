package cz.cuni.mff.d3s.autodebugger.runner.recording;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class RecordRequestTest {

    private static final String BASE_DIR = Path.of("/home/user/calc").toAbsolutePath().toString();

    @Test
    void readsTheTargetsAndTheJavaPart() throws Exception {
        RecordRequest request = parse(json(1, "java",
                "[{ \"signature\": \"com.example.A.f(int)\", \"displayName\": \"A.f(int)\", \"capture\": [\"0:int\"] }]",
                BASE_DIR));

        assertEquals("calc", request.name());
        assertEquals(List.of(new RecordRequest.Target("com.example.A.f(int)", List.of("0:int"))), request.targets());
        assertEquals(Path.of(BASE_DIR), request.baseDir());
        assertEquals("calc.jar", request.javaPart().path("jar").asText());
    }

    @Test
    void refusesARequestThatBreaksTheContract() {
        String target = "[{ \"signature\": \"com.example.A.f(int)\", \"capture\": [\"0:int\"] }]";
        for (String json : List.of(
                json(2, "java", target, BASE_DIR),
                json(1, "csharp", target, BASE_DIR),
                json(1, "java", "[]", BASE_DIR),
                json(1, "java", "[{ \"capture\": [] }]", BASE_DIR),
                json(1, "java", "[{ \"signature\": \"com.example.A.f(int)\", \"capture\": [\"0:int\", \"0:int\"] }]",
                        BASE_DIR),
                json(1, "java", target, "relative/calc"))) {
            assertThrows(IllegalArgumentException.class, () -> parse(json), json);
        }
    }

    private static String json(int schemaVersion, String language, String targets, String baseDir) {
        return """
                { "schemaVersion": %d, "name": "calc", "language": "%s", "targets": %s, "baseDir": %s,
                  "java": { "jar": "calc.jar" } }"""
                .formatted(schemaVersion, language, targets, RecordArgumentsMapperTest.quoted(baseDir));
    }

    private static RecordRequest parse(String json) throws Exception {
        return RecordRequest.fromJson(new ObjectMapper().readTree(json));
    }
}
