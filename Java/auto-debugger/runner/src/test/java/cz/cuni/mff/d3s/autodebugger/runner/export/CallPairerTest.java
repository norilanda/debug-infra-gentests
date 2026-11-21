package cz.cuni.mff.d3s.autodebugger.runner.export;

import cz.cuni.mff.d3s.autodebugger.model.common.trace.RecordedEvent;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.RecordedOutcome;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class CallPairerTest {

    /** An entry event whose slot 0 holds {@code n}, so a test can tell the calls apart. */
    private static RecordedEvent entryWithArg(int n) {
        var event = new RecordedEvent(true);
        event.putValue(0, n);
        return event;
    }

    /** An exit event whose slot 0 holds {@code n} and whose call returned. */
    private static RecordedEvent returnedExitWithArg(int n) {
        var event = new RecordedEvent(false);
        event.putValue(0, n);
        event.setOutcome(RecordedOutcome.returnedNormally());
        return event;
    }

    private static Object entryArg(RecordedCall call) {
        return call.entry().getValuesBySlotId().get(0);
    }

    private static Object exitArg(RecordedCall call) {
        return call.exit().getValuesBySlotId().get(0);
    }

    @Test
    void pairsOneCall() {
        var entry = entryWithArg(7);
        var exit = returnedExitWithArg(7);

        List<RecordedCall> calls = CallPairer.pair(List.of(entry, exit));

        assertEquals(1, calls.size());
        RecordedCall call = calls.get(0);
        assertEquals(0, call.callIndex());
        assertSame(entry, call.entry());
        assertSame(exit, call.exit());
        assertTrue(call.isFinished());
        assertEquals(RecordedOutcome.returnedNormally(), call.exit().getOutcome());
    }

    @Test
    void pairsRecursiveCallsInnermostFirstAndNumbersThemInStartOrder() {
        // f(3) calls f(2) calls f(1): entries 3 2 1, exits 1 2 3.
        List<RecordedCall> calls = CallPairer.pair(List.of(
                entryWithArg(3), entryWithArg(2), entryWithArg(1),
                returnedExitWithArg(1), returnedExitWithArg(2), returnedExitWithArg(3)));

        assertEquals(3, calls.size());
        int[] expectedArgs = {3, 2, 1};
        for (int i = 0; i < 3; i++) {
            assertEquals(i, calls.get(i).callIndex());
            assertEquals(expectedArgs[i], entryArg(calls.get(i)));
            assertEquals(expectedArgs[i], exitArg(calls.get(i)));
        }
    }

    @Test
    void pairsSiblingCallsInsideOneCall() {
        // f(0) calls f(1), then f(2): the inner calls run one after another, and f(0) still gets the last exit.
        List<RecordedCall> calls = CallPairer.pair(List.of(
                entryWithArg(0),
                entryWithArg(1), returnedExitWithArg(1),
                entryWithArg(2), returnedExitWithArg(2),
                returnedExitWithArg(0)));

        assertEquals(3, calls.size());
        for (int i = 0; i < 3; i++) {
            assertEquals(i, calls.get(i).callIndex());
            assertEquals(i, entryArg(calls.get(i)));
            assertEquals(i, exitArg(calls.get(i)));
        }
    }

    @Test
    void keepsTheOutcomeOfACallThatThrew() {
        var exit = new RecordedEvent(false);
        exit.putValue(0, 0);
        exit.setOutcome(RecordedOutcome.threwException("java.lang.ArithmeticException", "/ by zero"));

        List<RecordedCall> calls = CallPairer.pair(List.of(entryWithArg(0), exit));

        RecordedOutcome outcome = calls.get(0).exit().getOutcome();
        assertTrue(outcome.threw());
        assertEquals("java.lang.ArithmeticException", outcome.exceptionClass());
        assertEquals("/ by zero", outcome.message());
    }

    @Test
    void nestedCallsWithoutExitAreAllUnfinishedButFinishedInnerCallsArePaired() {
        // f(0) calls f(1), which returns, then f(2), and the process dies inside f(2).
        List<RecordedCall> calls = CallPairer.pair(List.of(
                entryWithArg(0),
                entryWithArg(1), returnedExitWithArg(1),
                entryWithArg(2)));

        assertEquals(3, calls.size());
        for (int i = 0; i < 3; i++) {
            assertEquals(i, calls.get(i).callIndex());
            assertEquals(i, entryArg(calls.get(i)));
        }
        assertFalse(calls.get(0).isFinished());
        assertNull(calls.get(0).exit());
        assertTrue(calls.get(1).isFinished());
        assertEquals(1, exitArg(calls.get(1)));
        assertFalse(calls.get(2).isFinished());
        assertNull(calls.get(2).exit());
    }

    @Test
    void skipsAnExitWithoutAnOpenCall() {
        List<RecordedCall> calls = CallPairer.pair(List.of(
                returnedExitWithArg(9),
                entryWithArg(1), returnedExitWithArg(1)));

        assertEquals(1, calls.size());
        assertEquals(0, calls.get(0).callIndex());
        assertEquals(1, entryArg(calls.get(0)));
        assertEquals(1, exitArg(calls.get(0)));
    }

    @Test
    void recordedCallRejectsEventsOfTheWrongKind() {
        var entry = new RecordedEvent(true);
        var exit = new RecordedEvent(false);

        assertThrows(IllegalArgumentException.class, () -> new RecordedCall(0, exit, null));
        assertThrows(IllegalArgumentException.class, () -> new RecordedCall(0, entry, entry));
        assertThrows(NullPointerException.class, () -> new RecordedCall(0, null, exit));
    }
}
