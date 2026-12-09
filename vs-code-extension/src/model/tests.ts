/** Where a test is written: `file` is relative to the run directory, with `/` between folders. */
export interface TestLocation {
    file: string;
    /** Counted from 1. */
    line?: number;
}

/** One test of `tests.json`. */
export interface GeneratedTest {
    /** The backend's own id: only compared and passed back to `run-tests`, never interpreted. */
    testId: string;
    name?: string;
    group?: string;
    location?: TestLocation;
    /** The calls the test repeats, ascending; empty for a synthetic test. */
    callIndices: number[];
}

/** Contents of `tests.json`. */
export interface GeneratedTests {
    schemaVersion: number;
    tests: GeneratedTest[];
}

/** The test's name, or the part of its `testId` after the first `#`, e.g. `testDivide_Scenario1`. */
export function testDisplayName(test: GeneratedTest): string {
    if (test.name !== undefined) {
        return test.name;
    }
    const afterHash = test.testId.slice(test.testId.indexOf('#') + 1);
    // A testId ending in `#` would otherwise get an empty name
    return afterHash.length > 0 ? afterHash : test.testId;
}

/** The test's group, or the part of its `testId` before the first `#`; `undefined` when it has neither. */
export function testGroupName(test: GeneratedTest): string | undefined {
    if (test.group !== undefined) {
        return test.group;
    }
    const hashIndex = test.testId.indexOf('#');
    // No `#`, or `#` first: no group to show
    return hashIndex > 0 ? test.testId.slice(0, hashIndex) : undefined;
}

/** The tests under each group name, groups in the order they first appear; tests without a group come last. */
export function testsByGroupName(tests: GeneratedTest[]): Map<string | undefined, GeneratedTest[]> {
    const testsByGroup = new Map<string | undefined, GeneratedTest[]>();
    const ungroupedTests: GeneratedTest[] = [];
    for (const test of tests) {
        const groupName = testGroupName(test);
        if (groupName === undefined) {
            ungroupedTests.push(test);
        } else {
            const groupTests = testsByGroup.get(groupName);
            if (groupTests) {
                groupTests.push(test);
            } else {
                testsByGroup.set(groupName, [test]);
            }
        }
    }
    if (ungroupedTests.length > 0) {
        testsByGroup.set(undefined, ungroupedTests);
    }
    return testsByGroup;
}

const LISTED_CALLS_LIMIT = 3;

/** Which recorded calls the test repeats, short enough for one line, e.g. `calls 0, 2` or `calls 3, 4, 7 and 2 more`. */
export function repeatedCallsText(test: GeneratedTest): string {
    const callIndices = test.callIndices;
    if (callIndices.length === 0) {
        return 'no recorded call';
    }
    if (callIndices.length === 1) {
        return `call ${callIndices[0]}`;
    }
    const listedCalls = callIndices.slice(0, LISTED_CALLS_LIMIT).join(', ');
    const unlistedCount = callIndices.length - LISTED_CALLS_LIMIT;
    return unlistedCount > 0
        ? `calls ${listedCalls} and ${unlistedCount} more`
        : `calls ${listedCalls}`;
}
