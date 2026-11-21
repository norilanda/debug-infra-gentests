package cz.cuni.mff.d3s.autodebugger.runner.export;

import cz.cuni.mff.d3s.autodebugger.model.common.trace.RecordedEvent;

import java.util.Objects;

/**
 * One call of the target method: its entry event and, if the call finished, its exit event.
 *
 * @param callIndex position of the call in start order, starting at 0 (the contract's {@code callIndex})
 * @param entry     the event from the entry hook
 * @param exit      the event from the exit hook, or {@code null} if the call did not finish
 */
public record RecordedCall(int callIndex, RecordedEvent entry, RecordedEvent exit) {

    public RecordedCall {
        Objects.requireNonNull(entry, "entry");
        if (!entry.isEntryEvent()) {
            throw new IllegalArgumentException("entry must be an entry event");
        }
        if ((exit != null) && exit.isEntryEvent()) {
            throw new IllegalArgumentException("exit must be an exit event");
        }
    }

    /** True if the exit event of the call was recorded. */
    public boolean isFinished() {
        return exit != null;
    }
}
