package cz.cuni.mff.d3s.autodebugger.runner.export;

import cz.cuni.mff.d3s.autodebugger.model.common.trace.RecordedEvent;
import lombok.extern.slf4j.Slf4j;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;

/**
 * Pairs the hook events of the target method into calls. Calls of one thread are nested, so an exit event belongs
 * to the innermost open call; a stack of open calls pairs them, also for recursion. A lost exit in the middle of the
 * trace can't be detected.
 */
@Slf4j
public final class CallPairer {

    private CallPairer() {}

    /**
     * Pairs the events into calls.
     *
     * <p>Calls are numbered in the order they started. A call that is still open when the events end has no exit.
     * An exit event with no open call is logged and skipped. An exit event without an outcome is kept as it is.
     *
     * @param events the hook events in the order the collector received them
     * @return the calls, ordered by {@code callIndex}
     */
    public static List<RecordedCall> pair(List<RecordedEvent> events) {
        List<RecordedEvent> entries = new ArrayList<>();
        List<RecordedEvent> exits = new ArrayList<>();
        // Call indices of the calls that have started but not finished, innermost on top.
        Deque<Integer> openCalls = new ArrayDeque<>();
        // Counted and logged once at the end
        int exitsWithoutOutcome = 0;

        for (int eventIndex = 0; eventIndex < events.size(); eventIndex++) {
            RecordedEvent event = events.get(eventIndex);

            if (event.isEntryEvent()) {
                openCalls.push(entries.size());
                entries.add(event);
                exits.add(null);
            } else if (openCalls.isEmpty()) {
                log.warn("Exit event {} has no open call, skipped", eventIndex);
            } else {
                int callIndex = openCalls.pop();
                if (event.getOutcome() == null) {
                    exitsWithoutOutcome++;
                }
                exits.set(callIndex, event);
            }
        }

        if (exitsWithoutOutcome > 0) {
            log.warn("{} exit event(s) have no outcome", exitsWithoutOutcome);
        }

        if (!openCalls.isEmpty()) {
            log.warn("{} call(s) did not finish: {}", openCalls.size(), openCalls);
        }

        List<RecordedCall> calls = new ArrayList<>(entries.size());
        for (int callIndex = 0; callIndex < entries.size(); callIndex++) {
            calls.add(new RecordedCall(callIndex, entries.get(callIndex), exits.get(callIndex)));
        }
        return calls;
    }
}
