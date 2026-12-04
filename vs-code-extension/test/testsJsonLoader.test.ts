import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contractFileNames } from '../src/model/constants';
import type { Trace } from '../src/model/trace';
import {
    parseAndValidateTestsJson,
    testsMismatchWithTrace,
    type TestsLoad,
} from '../src/runs/testsJsonLoader';
import { examplesDir } from './helpers/schemaValidation';

const reasonOf = (load: TestsLoad) => (load.ok ? '' : load.reason);
const testsText = (tests: unknown[]) => JSON.stringify({ schemaVersion: 1, tests });
const test = (testId: string, callIndices: number[], extra: Record<string, unknown> = {}) => ({
    testId,
    callIndices,
    ...extra,
});

describe('parseAndValidateTestsJson', () => {
    it.each(['divider', 'objects', 'account'])('reads the contract example %s', (example) => {
        const text = readFileSync(join(examplesDir, example, contractFileNames.tests), 'utf8');
        expect(reasonOf(parseAndValidateTestsJson(text))).toBe('');
    });

    it.each([
        ['no tests', []],
        ['a synthetic test', [test('T#a', [])]],
        [
            'a test with name, group and location',
            [
                test('7', [0, 2], {
                    name: 'adds',
                    group: 'Calc',
                    location: { file: 'T.java', line: 3 },
                }),
            ],
        ],
        ['a location without a line', [test('T#a', [0], { location: { file: 'T.java' } })]],
    ])('reads %s', (_name, tests) => {
        expect(reasonOf(parseAndValidateTestsJson(testsText(tests)))).toBe('');
    });

    it.each([
        ['no tests key', '{"schemaVersion": 1}', 'tests.json is missing the required key "tests"'],
        [
            'tests that are not a list',
            '{"schemaVersion": 1, "tests": {}}',
            '"tests" in tests.json has the wrong shape',
        ],
        [
            'a newer schemaVersion',
            '{"schemaVersion": 2, "tests": []}',
            'This run was written by a newer backend (schemaVersion 2); update the extension',
        ],
    ])('rejects %s', (_name, text, reason) => {
        expect(reasonOf(parseAndValidateTestsJson(text))).toBe(reason);
    });

    it.each([
        [
            'an empty testId',
            [test('', [])],
            'Test 0 in tests.json: "testId" is missing or not a non-empty string',
        ],
        [
            'the same testId twice',
            [test('T#a', []), test('T#a', [])],
            'Test 1 in tests.json: testId "T#a" appears twice',
        ],
        [
            'an empty name',
            [test('T#a', [], { name: '' })],
            'Test 0 in tests.json: "name" is not a non-empty string',
        ],
        [
            'a location without a file',
            [test('T#a', [], { location: { line: 3 } })],
            'Test 0 in tests.json: "location.file" is missing or not a non-empty string',
        ],
        [
            'a location at line 0',
            [test('T#a', [], { location: { file: 'T.java', line: 0 } })],
            'Test 0 in tests.json: "location.line" is not a line number counted from 1',
        ],
        [
            'callIndices that are not a list',
            [{ testId: 'T#a' }],
            'Test 0 in tests.json: "callIndices" is missing or not a list',
        ],
        [
            'a negative call index',
            [test('T#a', [-1])],
            'Test 0 in tests.json: "callIndices" holds -1, which is not a call index',
        ],
        [
            'call indices out of order',
            [test('T#a', [2, 1])],
            'Test 0 in tests.json: "callIndices" is not in ascending order without repeats',
        ],
        [
            'a call in two tests',
            [test('T#a', [0, 1]), test('T#b', [1])],
            'Call 1 belongs to tests 0 and 1 in tests.json; a call has at most one test',
        ],
    ])('rejects %s', (_name, tests, reason) => {
        expect(reasonOf(parseAndValidateTestsJson(testsText(tests)))).toBe(reason);
    });
});

describe('testsMismatchWithTrace', () => {
    const traceWithCalls = (count: number) =>
        ({
            schemaVersion: 1,
            calls: Array.from({ length: count }, (_, i) => ({ callIndex: i })),
        }) as Trace;

    it('accepts tests whose calls are all in the trace', () => {
        const tests = { schemaVersion: 1, tests: [test('T#a', [0, 2])] };
        expect(testsMismatchWithTrace(tests, traceWithCalls(3))).toBeUndefined();
    });

    it('names the first test that repeats a call the trace does not have', () => {
        const tests = { schemaVersion: 1, tests: [test('T#a', [0]), test('T#b', [3])] };
        expect(testsMismatchWithTrace(tests, traceWithCalls(3))).toBe(
            'Test "T#b" in tests.json repeats call 3, but trace.json has 3 call(s)',
        );
    });
});
