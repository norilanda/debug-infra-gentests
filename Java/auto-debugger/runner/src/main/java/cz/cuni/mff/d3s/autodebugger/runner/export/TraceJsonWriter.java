package cz.cuni.mff.d3s.autodebugger.runner.export;

import com.fasterxml.jackson.core.JsonEncoding;
import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.RecordedOutcome;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.List;

/**
 * Writes trace.json, every recorded call of the target method, into the run's output directory.
 *
 * <p>The calls are streamed one by one, so a large trace is never held in memory as one JSON tree. The file is written
 * to a temporary file first and then moved into place, so readers never see a partial file.
 *
 * <p>Every call names the one target method of the run, {@link RunJsonWriter#TARGET_ID}. The collector doesn't
 * record threads, so neither {@code threads} nor a call's {@code thread} is written.
 *
 * <p>A finished call whose exit event has no outcome is written with its exit and without {@code outcome}: the
 * collector sent none, and writing {@code returned} would claim something that wasn't recorded.
 */
public final class TraceJsonWriter {

    public static final String FILE_NAME = "trace.json";
    public static final int SCHEMA_VERSION = 1;

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private TraceJsonWriter() {}

    /**
     * Writes trace.json.
     *
     * @param outputDirectory the run's output directory
     * @param calls           the paired calls, ordered by {@code callIndex}
     * @param captured        the captured identifiers, as written to run.json
     * @return the path of the written file
     */
    public static Path write(Path outputDirectory, List<RecordedCall> calls, List<CapturedIdentifiers.Captured> captured)
            throws IOException {
        Files.createDirectories(outputDirectory);
        Path target = outputDirectory.resolve(FILE_NAME);
        Path temp = outputDirectory.resolve(FILE_NAME + ".tmp");

        try (JsonGenerator out = MAPPER.getFactory().createGenerator(temp.toFile(), JsonEncoding.UTF8)) {
            out.setCodec(MAPPER);
            out.useDefaultPrettyPrinter();
            out.writeStartObject();
            out.writeNumberField("schemaVersion", SCHEMA_VERSION);
            out.writeArrayFieldStart("calls");
            for (RecordedCall call : calls) {
                writeCall(out, call, captured);
            }
            out.writeEndArray();
            out.writeEndObject();
        } catch (IOException | RuntimeException e) {
            Files.deleteIfExists(temp);
            throw e;
        }
        Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        return target;
    }

    private static void writeCall(JsonGenerator out, RecordedCall call, List<CapturedIdentifiers.Captured> captured)
            throws IOException {
        out.writeStartObject();
        out.writeNumberField("callIndex", call.callIndex());
        out.writeNumberField("target", RunJsonWriter.TARGET_ID);
        out.writeFieldName("entry");
        out.writeTree(ValueConverter.convertSnapshot(call.entry().getValuesBySlotId(), captured));

        out.writeFieldName("exit");
        if (call.isFinished()) {
            out.writeTree(ValueConverter.convertSnapshot(call.exit().getValuesBySlotId(), captured));
            RecordedOutcome outcome = call.exit().getOutcome();
            if (outcome != null) {
                writeOutcome(out, outcome);
            }
        } else {
            // The call didn't finish: exit is null and there is no outcome
            out.writeNull();
        }
        out.writeEndObject();
    }

    private static void writeOutcome(JsonGenerator out, RecordedOutcome outcome) throws IOException {
        out.writeObjectFieldStart("outcome");
        if (outcome.threw()) {
            out.writeStringField("kind", "threw");
            out.writeStringField("exception", outcome.exceptionClass());
            out.writeStringField("message", outcome.message());
        } else {
            out.writeStringField("kind", "returned");
        }
        out.writeEndObject();
    }
}
