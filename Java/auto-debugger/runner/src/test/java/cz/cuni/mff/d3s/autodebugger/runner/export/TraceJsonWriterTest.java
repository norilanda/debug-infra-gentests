package cz.cuni.mff.d3s.autodebugger.runner.export;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.RecordedEvent;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.RecordedOutcome;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.ValueMarker;
import cz.cuni.mff.d3s.autodebugger.runner.export.CapturedIdentifiers.Captured;
import cz.cuni.mff.d3s.autodebugger.runner.export.CapturedIdentifiers.Kind;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class TraceJsonWriterTest {

    private static final List<Captured> CAPTURED = List.of(
            new Captured(1, Kind.ARGUMENT, "arg0", "java.lang.String"),
            new Captured(2, Kind.ARGUMENT, "arg1", "int"));

    @TempDir
    Path tempDir;

    private static RecordedEvent event(boolean isEntry, Object arg0, Object arg1) {
        var event = new RecordedEvent(isEntry);
        event.putValue(1, arg0);
        event.putValue(2, arg1);
        return event;
    }

    private static RecordedEvent exit(Object arg0, Object arg1, RecordedOutcome outcome) {
        var event = event(false, arg0, arg1);
        if (outcome != null) {
            event.setOutcome(outcome);
        }
        return event;
    }

    private JsonNode writeAndRead(List<RecordedEvent> events) throws Exception {
        Path written = TraceJsonWriter.write(tempDir, CallPairer.pair(events), CAPTURED);
        assertEquals(tempDir.resolve("trace.json"), written);
        assertFalse(Files.exists(tempDir.resolve("trace.json.tmp")));
        return new ObjectMapper().readTree(written.toFile());
    }

    @Test
    void writesFinishedThrownAndUnfinishedCalls() throws Exception {
        JsonNode trace = writeAndRead(List.of(
                event(true, "ab", 2), exit("ab", 2, RecordedOutcome.returnedNormally()),
                event(true, ValueMarker.NULL, 0),
                exit(ValueMarker.NULL, 0, RecordedOutcome.threwException("java.lang.ArithmeticException", "/ by zero")),
                event(true, "c", 1)));

        assertEquals(1, trace.get("schemaVersion").asInt());
        assertFalse(trace.has("threads"));
        JsonNode calls = trace.get("calls");
        assertEquals(3, calls.size());
        for (JsonNode call : calls) {
            assertEquals(RunJsonWriter.TARGET_ID, call.get("target").asInt());
            assertFalse(call.has("thread"));
        }

        JsonNode returned = calls.get(0);
        assertEquals(0, returned.get("callIndex").asInt());
        assertEquals("ab", returned.get("entry").get("1").get("value").asText());
        assertEquals(2, returned.get("exit").get("2").get("value").asInt());
        assertEquals("returned", returned.get("outcome").get("kind").asText());

        JsonNode threw = calls.get(1);
        assertEquals("null", threw.get("entry").get("1").get("kind").asText());
        assertEquals("threw", threw.get("outcome").get("kind").asText());
        assertEquals("java.lang.ArithmeticException", threw.get("outcome").get("exception").asText());
        assertEquals("/ by zero", threw.get("outcome").get("message").asText());

        JsonNode unfinished = calls.get(2);
        assertEquals(2, unfinished.get("callIndex").asInt());
        assertTrue(unfinished.get("exit").isNull());
        assertFalse(unfinished.has("outcome"));
    }

    @Test
    void finishedCallWithoutOutcomeHasItsExitButNoOutcome() throws Exception {
        JsonNode call = writeAndRead(List.of(event(true, "a", 1), exit("a", 1, null))).get("calls").get(0);

        assertEquals("a", call.get("exit").get("1").get("value").asText());
        assertFalse(call.has("outcome"));
    }
}
