package cz.cuni.mff.d3s.autodebugger.runner.export;

import cz.cuni.mff.d3s.autodebugger.model.common.RunConfiguration;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.RecordedEvents;
import cz.cuni.mff.d3s.autodebugger.runner.args.Arguments;
import lombok.extern.slf4j.Slf4j;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.ObjectInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Writes the contract files of a run into its output directory. This is the one entry point the runner calls.
 * Export failures are logged and never replace the run's own error.
 */
@Slf4j
public final class RunExporter {

    private RunExporter() {}

    /**
     * Writes run.json. {@code config} is null when the run configuration could not be created; then the captured
     * values are unknown and the output directory is taken from the arguments, and without an explicit output
     * directory nothing is written. {@code failure} is null when the run succeeded. {@code createdAt} is written
     * in whole seconds. {@code callCount} is what {@link #writeTraceJson} returned, or null if trace.json wasn't written.
     */
    public static void writeRunJson(Arguments arguments, RunConfiguration config, Instant createdAt, Throwable failure,
                                    Integer callCount) {
        try {
            Path outputDirectory = config != null ? config.getOutputDirectory()
                    : arguments.outputDirectory != null ? Path.of(arguments.outputDirectory) : null;
            if (outputDirectory == null) {
                log.warn("No output directory known, run.json not written");
                return;
            }

            // trace.json belongs to this run only if this run wrote it; otherwise remove one left from an earlier run
            if ((callCount == null) && Files.deleteIfExists(outputDirectory.resolve(TraceJsonWriter.FILE_NAME))) {
                log.info("Deleted trace.json of an earlier run in {}", outputDirectory);
            }

            var summary = new RunJsonWriter.RunSummary(
                    arguments.language.getIdentifier(),
                    arguments.targetMethodReference,
                    config != null ? CapturedIdentifiers.from(config.getExportableValues()) : List.of(),
                    arguments.traceMode != null ? arguments.traceMode.toLowerCase(Locale.ROOT) : null,
                    failure == null,
                    failure == null ? null : describe(failure),
                    createdAt.truncatedTo(ChronoUnit.SECONDS),
                    callCount);
            Path written = RunJsonWriter.write(outputDirectory, summary);
            log.info("Run summary written to: {}", written);
        } catch (Exception e) {
            log.error("Failed to write run.json", e);
        }
    }

    /**
     * Writes trace.json from the calls file the collector wrote: reads the hook events, pairs them into calls and
     * writes the calls with their values converted to the contract's value kinds.
     *
     * @param config        the run configuration (output directory and captured values)
     * @param callsFilePath the calls file ({@code traces/calls-<runId>.ser})
     * @return the number of calls written, or null if trace.json wasn't written (the reason is logged)
     */
    public static Integer writeTraceJson(RunConfiguration config, Path callsFilePath) {
        try {
            if ((callsFilePath == null) || !Files.exists(callsFilePath)) {
                log.warn("No calls file at {}, trace.json not written", callsFilePath);
                return null;
            }

            List<RecordedCall> calls = CallPairer.pair(readRecordedEvents(callsFilePath).getEvents());
            List<CapturedIdentifiers.Captured> captured = CapturedIdentifiers.from(config.getExportableValues());
            Path written = TraceJsonWriter.write(config.getOutputDirectory(), calls, captured);
            log.info("Trace with {} calls written to: {}", calls.size(), written);
            return calls.size();
        } catch (Exception e) {
            log.error("Failed to write trace.json", e);
            return null;
        }
    }

    private static RecordedEvents readRecordedEvents(Path callsFilePath) throws IOException, ClassNotFoundException {
        try (var in = new ObjectInputStream(new BufferedInputStream(Files.newInputStream(callsFilePath)))) {
            return (RecordedEvents) in.readObject();
        }
    }

    /** The exception's message, followed by its causes' messages, e.g. "Failed to create run configuration: DiSL home ...". */
    static String describe(Throwable failure) {
        var parts = new ArrayList<String>();
        for (Throwable t = failure; t != null && parts.size() < 5; t = t.getCause()) {
            String message = t.getMessage() != null && !t.getMessage().isBlank() ? t.getMessage() : t.getClass().getName();
            if (parts.isEmpty() || !parts.get(parts.size() - 1).contains(message)) {
                parts.add(message);
            }
        }
        return String.join(": ", parts);
    }
}
