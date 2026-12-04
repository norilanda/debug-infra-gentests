package cz.cuni.mff.d3s.autodebugger.runner.export;

import cz.cuni.mff.d3s.autodebugger.model.common.tests.GeneratedTestInputs;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.ValueMarker;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Links generated tests to the recorded calls they reproduce, for {@code callIndices} in tests.json. A call belongs to
 * the first test whose every input equals the call's entry value in the same slot, so a call has at most one test.
 */
public final class TestCallMatcher {

    private TestCallMatcher() {}

    /**
     * The calls each test reproduces, by test method name, in the order of {@code tests}. A test that matches no call
     * (a synthetic combination) maps to an empty list.
     *
     * @param tests the inputs of each generated test method
     * @param calls the recorded calls, ordered by {@code callIndex}
     */
    public static Map<String, List<Integer>> callIndicesByTestMethod(List<GeneratedTestInputs> tests,
                                                                     List<RecordedCall> calls) {
        Map<String, List<Integer>> callIndicesByTestMethod = new LinkedHashMap<>();
        for (GeneratedTestInputs test : tests) {
            callIndicesByTestMethod.put(test.testMethodName(), new ArrayList<>());
        }
        for (RecordedCall call : calls) {
            for (GeneratedTestInputs test : tests) {
                if (testInputsEqualCallEntryValues(test, call)) {
                    callIndicesByTestMethod.get(test.testMethodName()).add(call.callIndex());
                    break;
                }
            }
        }
        return callIndicesByTestMethod;
    }

    private static boolean testInputsEqualCallEntryValues(GeneratedTestInputs test, RecordedCall call) {
        // A test with no inputs would match every call without telling them apart
        if (test.valuesBySlotId().isEmpty()) {
            return false;
        }
        Map<Integer, Object> entryValues = call.entry().getValuesBySlotId();
        return test.valuesBySlotId().entrySet().stream()
                .allMatch(input -> entryValues.containsKey(input.getKey())
                        && testInputEqualsRecordedValue(input.getValue(), entryValues.get(input.getKey())));
    }

    /**
     * The collector records null as {@link ValueMarker#NULL}, so a test passing null matches it. A value recorded as
     * skipped or truncated matches nothing: we don't know it.
     */
    private static boolean testInputEqualsRecordedValue(Object testInput, Object recordedValue) {
        if (testInput == null) {
            return recordedValue == ValueMarker.NULL;
        }
        return Objects.equals(testInput, recordedValue);
    }
}
