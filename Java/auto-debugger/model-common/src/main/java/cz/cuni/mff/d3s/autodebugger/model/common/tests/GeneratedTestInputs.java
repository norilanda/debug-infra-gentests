package cz.cuni.mff.d3s.autodebugger.model.common.tests;

import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/**
 * The recorded values a generated test method passes to the target, e.g. {@code testAdd_Scenario1} with
 * {@code {0: 1, 1: 2}}, so we can find which recorded calls the test repeats.
 *
 * @param testMethodName the method's name in the generated test class
 * @param valuesBySlotId the values the test sets, by the slot ID the collector recorded them under
 */
public record GeneratedTestInputs(String testMethodName, Map<Integer, Object> valuesBySlotId) {

    public GeneratedTestInputs {
        valuesBySlotId = Collections.unmodifiableMap(new HashMap<>(valuesBySlotId));
    }
}
