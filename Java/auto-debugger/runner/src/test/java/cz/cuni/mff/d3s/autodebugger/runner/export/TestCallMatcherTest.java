package cz.cuni.mff.d3s.autodebugger.runner.export;

import cz.cuni.mff.d3s.autodebugger.model.common.tests.GeneratedTestInputs;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.RecordedEvent;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.ValueMarker;
import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class TestCallMatcherTest {

    /** A call whose entry holds {@code a} in slot 0 and {@code b} in slot 1, like {@code add(a, b)}. */
    private static RecordedCall addCall(int callIndex, Object a, Object b) {
        var entry = new RecordedEvent(true);
        entry.putValue(0, a);
        entry.putValue(1, b);
        return new RecordedCall(callIndex, entry, null);
    }

    private static GeneratedTestInputs addTest(String methodName, Object a, Object b) {
        var values = new HashMap<Integer, Object>();
        values.put(0, a);
        values.put(1, b);
        return new GeneratedTestInputs(methodName, values);
    }

    @Test
    void linksEachTestToTheCallWithTheSameArguments() {
        var tests = List.of(addTest("t1", 1, 2), addTest("t2", 3, 4));
        var calls = List.of(addCall(0, 3, 4), addCall(1, 1, 2));

        var result = TestCallMatcher.callIndicesByTestMethod(tests, calls);

        assertEquals(Map.of("t1", List.of(1), "t2", List.of(0)), result);
    }

    @Test
    void identicalCallsShareOneTest() {
        var tests = List.of(addTest("t1", 1, 2));
        var calls = List.of(addCall(0, 1, 2), addCall(1, 5, 6), addCall(2, 1, 2));

        assertEquals(List.of(0, 2), TestCallMatcher.callIndicesByTestMethod(tests, calls).get("t1"));
    }

    @Test
    void syntheticTestGetsNoCallsAndKeepsItsPlace() {
        var tests = List.of(addTest("mixed", 1, 4), addTest("real", 1, 2));
        var calls = List.of(addCall(0, 1, 2));

        var result = TestCallMatcher.callIndicesByTestMethod(tests, calls);

        assertEquals(List.of("mixed", "real"), List.copyOf(result.keySet()));
        assertEquals(List.of(), result.get("mixed"));
        assertEquals(List.of(0), result.get("real"));
    }

    @Test
    void callWithoutMatchingTestBelongsToNoTest() {
        var result = TestCallMatcher.callIndicesByTestMethod(List.of(addTest("t1", 1, 2)), List.of(addCall(0, 9, 9)));

        assertEquals(List.of(), result.get("t1"));
    }

    @Test
    void callBelongsToTheFirstMatchingTestOnly() {
        // Two tests with the same inputs, e.g. a generator that repeats a scenario
        var tests = List.of(addTest("first", 1, 2), addTest("second", 1, 2));

        var result = TestCallMatcher.callIndicesByTestMethod(tests, List.of(addCall(0, 1, 2)));

        assertEquals(List.of(0), result.get("first"));
        assertEquals(List.of(), result.get("second"));
    }

    @Test
    void nullArgumentMatchesTheRecordedNullMarker() {
        var result = TestCallMatcher.callIndicesByTestMethod(
                List.of(addTest("t1", null, 2)), List.of(addCall(0, ValueMarker.NULL, 2)));

        assertEquals(List.of(0), result.get("t1"));
    }

    @Test
    void valueRecordedAsSkippedOrTruncatedMatchesNoTest() {
        var tests = List.of(addTest("t1", null, 2), addTest("t2", 1, 2));
        var calls = List.of(addCall(0, ValueMarker.SKIPPED, 2), addCall(1, ValueMarker.TRUNCATED, 2));

        var result = TestCallMatcher.callIndicesByTestMethod(tests, calls);

        assertEquals(List.of(), result.get("t1"));
        assertEquals(List.of(), result.get("t2"));
    }

    @Test
    void testWithoutInputsMatchesNoCall() {
        var result = TestCallMatcher.callIndicesByTestMethod(
                List.of(new GeneratedTestInputs("t1", Map.of())), List.of(addCall(0, 1, 2)));

        assertEquals(List.of(), result.get("t1"));
    }

    @Test
    void testUsingOnlySomeSlotsMatchesOnThoseSlots() {
        var tests = List.of(new GeneratedTestInputs("t1", Map.of(1, 2)));

        assertEquals(List.of(0), TestCallMatcher.callIndicesByTestMethod(tests, List.of(addCall(0, 7, 2))).get("t1"));
    }
}
