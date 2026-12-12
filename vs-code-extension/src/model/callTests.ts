import type { ShownTestResult } from './results';
import { testDisplayName, type GeneratedTest } from './tests';
import type { CallTest, TimelineTests } from './tracePanelMessages';

/** The test of each call that a test repeats, by `callIndex`. Synthetic tests repeat no call, so they aren't in it. */
export function callTestsByCallIndex(
    tests: readonly GeneratedTest[],
    resultsByTestId: ReadonlyMap<string, ShownTestResult>,
    runningTestIds: ReadonlySet<string>,
): Map<number, CallTest> {
    const callTests = new Map<number, CallTest>();
    for (const test of tests) {
        if (test.callIndices.length === 0) {
            continue;
        }
        const callTest = callTestOf(test, resultsByTestId.get(test.testId), runningTestIds);
        for (const callIndex of test.callIndices) {
            callTests.set(callIndex, callTest);
        }
    }
    return callTests;
}

/** The test of the selected call, if a test repeats it, and why tests can't be run now, if they can't. */
export function timelineTestsOf(
    callTests: ReadonlyMap<number, CallTest>,
    selectedCallIndex: number | undefined,
    cannotRunReason: string | undefined,
): TimelineTests {
    const tests: TimelineTests = {};
    const selectedCallTest =
        selectedCallIndex === undefined ? undefined : callTests.get(selectedCallIndex);
    if (selectedCallTest) {
        tests.selectedCallTest = selectedCallTest;
    }
    if (cannotRunReason) {
        tests.cannotRunReason = cannotRunReason;
    }
    return tests;
}

function callTestOf(
    test: GeneratedTest,
    result: ShownTestResult | undefined,
    runningTestIds: ReadonlySet<string>,
): CallTest {
    const callTest: CallTest = {
        testId: test.testId,
        name: testDisplayName(test),
        state: runningTestIds.has(test.testId) ? 'running' : (result?.state ?? 'notRun'),
    };
    const firstMessageLine = result?.messageText?.split('\n', 1)[0];
    if (firstMessageLine && callTest.state !== 'running') {
        callTest.message = firstMessageLine;
    }
    return callTest;
}
