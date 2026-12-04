import type { GeneratedTests } from '../model/tests';
import type { Trace } from '../model/trace';
import {
    findFirstItemProblem,
    isNonEmptyString,
    isObject,
    type LoadFailure,
    parseVersionedJsonObject,
    readContractJson,
    readRequiredList,
} from './contractJsonChecks';

export type TestsLoad = { ok: true; tests: GeneratedTests } | LoadFailure;

export function parseAndValidateTestsJson(text: string): TestsLoad {
    const parsed = parseVersionedJsonObject(text, 'tests.json');
    if (!parsed.ok) {
        return parsed;
    }
    const tests = readRequiredList(parsed.data, 'tests', 'tests.json');
    if (!tests.ok) {
        return tests;
    }
    const testsProblem = findFirstItemProblem(tests.items, 'Test', 'tests.json', testProblem);
    if (testsProblem) {
        return { ok: false, reason: testsProblem };
    }

    // Rules across tests, checked once every test has the right shape
    const seenTestIds = new Set<string>();
    const testIndexByCallIndex = new Map<number, number>();
    for (let i = 0; i < tests.items.length; i++) {
        const { testId, callIndices } = tests.items[i] as { testId: string; callIndices: number[] };
        if (seenTestIds.has(testId)) {
            return {
                ok: false,
                reason: `Test ${i} in tests.json: testId "${testId}" appears twice`,
            };
        }
        seenTestIds.add(testId);
        for (const callIndex of callIndices) {
            const otherTest = testIndexByCallIndex.get(callIndex);
            if (otherTest !== undefined) {
                return {
                    ok: false,
                    reason: `Call ${callIndex} belongs to tests ${otherTest} and ${i} in tests.json; a call has at most one test`,
                };
            }
            testIndexByCallIndex.set(callIndex, i);
        }
    }
    return { ok: true, tests: parsed.data as unknown as GeneratedTests };
}

export async function readTestsJson(path: string): Promise<TestsLoad> {
    return readContractJson(path, 'tests.json', parseAndValidateTestsJson);
}

/**
 * Checks that every `callIndex` of a test is a call in trace.json. Returns an error for the first one that isn't, or
 * `undefined`. The tests.json loader can't check this: it doesn't read trace.json.
 */
export function testsMismatchWithTrace(tests: GeneratedTests, trace: Trace): string | undefined {
    for (const test of tests.tests) {
        const missingCall = test.callIndices.find((callIndex) => callIndex >= trace.calls.length);
        if (missingCall !== undefined) {
            return (
                `Test "${test.testId}" in tests.json repeats call ${missingCall}, ` +
                `but trace.json has ${trace.calls.length} call(s)`
            );
        }
    }
    return undefined;
}

/** What is wrong with one test, or `undefined` if nothing the extension relies on. */
function testProblem(test: unknown): string | undefined {
    if (!isObject(test)) {
        return 'not a JSON object';
    }
    if (!isNonEmptyString(test.testId)) {
        return '"testId" is missing or not a non-empty string';
    }
    for (const key of ['name', 'group'] as const) {
        if (test[key] !== undefined && !isNonEmptyString(test[key])) {
            return `"${key}" is not a non-empty string`;
        }
    }
    if (test.location !== undefined) {
        const problem = locationProblem(test.location);
        if (problem) {
            return problem;
        }
    }
    return callIndicesProblem(test.callIndices);
}

function locationProblem(location: unknown): string | undefined {
    if (!isObject(location)) {
        return '"location" is not a JSON object';
    }
    if (!isNonEmptyString(location.file)) {
        return '"location.file" is missing or not a non-empty string';
    }
    if (
        location.line !== undefined &&
        !(Number.isInteger(location.line) && (location.line as number) >= 1)
    ) {
        return '"location.line" is not a line number counted from 1';
    }
    return undefined;
}

function callIndicesProblem(callIndices: unknown): string | undefined {
    if (!Array.isArray(callIndices)) {
        return '"callIndices" is missing or not a list';
    }
    for (let i = 0; i < callIndices.length; i++) {
        const callIndex: unknown = callIndices[i];
        if (!Number.isInteger(callIndex) || (callIndex as number) < 0) {
            return `"callIndices" holds ${JSON.stringify(callIndex)}, which is not a call index`;
        }
        if (i > 0 && (callIndex as number) <= (callIndices[i - 1] as number)) {
            return '"callIndices" is not in ascending order without repeats';
        }
    }
    return undefined;
}
