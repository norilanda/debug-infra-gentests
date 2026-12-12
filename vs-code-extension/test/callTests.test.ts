import { describe, expect, it } from 'vitest';
import { callTestsByCallIndex, timelineTestsOf } from '../src/model/callTests';
import type { ShownTestResult } from '../src/model/results';
import type { RunSummary } from '../src/model/run';
import type { GeneratedTest } from '../src/model/tests';
import type { RecordedCall } from '../src/model/trace';
import { pageContainingCall } from '../src/runs/activeRunLoader';

const testOf = (testId: string, callIndices: number[]): GeneratedTest => ({ testId, callIndices });

const noResults = new Map<string, ShownTestResult>();
const noneRunning = new Set<string>();

describe('callTestsByCallIndex', () => {
    it('gives each call the test that repeats it, and no test to the other calls', () => {
        const callTests = callTestsByCallIndex(
            [testOf('Calc#a', [0, 2]), testOf('Calc#b', [3])],
            noResults,
            noneRunning,
        );
        expect([...callTests.keys()]).toEqual([0, 2, 3]);
        expect(callTests.get(2)).toEqual({ testId: 'Calc#a', name: 'a', state: 'notRun' });
        expect(callTests.get(1)).toBeUndefined();
    });

    it('leaves out synthetic tests, which repeat no call', () => {
        expect(callTestsByCallIndex([testOf('Calc#s', [])], noResults, noneRunning).size).toBe(0);
    });

    it("takes the state and the failure message's first line from the test's result", () => {
        const results = new Map<string, ShownTestResult>([
            ['Calc#a', { state: 'failed', messageText: 'expected 1\n\nat Calc.a' }],
        ]);
        expect(callTestsByCallIndex([testOf('Calc#a', [0])], results, noneRunning).get(0)).toEqual({
            testId: 'Calc#a',
            name: 'a',
            state: 'failed',
            message: 'expected 1',
        });
    });

    it('shows a running test as running, without its last message', () => {
        const results = new Map<string, ShownTestResult>([
            ['Calc#a', { state: 'failed', messageText: 'expected 1' }],
        ]);
        const callTests = callTestsByCallIndex(
            [testOf('Calc#a', [0])],
            results,
            new Set(['Calc#a']),
        );
        expect(callTests.get(0)).toEqual({ testId: 'Calc#a', name: 'a', state: 'running' });
    });
});

describe('timelineTestsOf', () => {
    const callTests = callTestsByCallIndex([testOf('T#a', [1])], noResults, noneRunning);

    it("gives the selected call's test and why tests can't run", () => {
        expect(timelineTestsOf(callTests, 1, 'Tests are already running.')).toEqual({
            selectedCallTest: { testId: 'T#a', name: 'a', state: 'notRun' },
            cannotRunReason: 'Tests are already running.',
        });
    });

    it('leaves out the test when no test repeats the selected call or no call is selected', () => {
        expect(timelineTestsOf(callTests, 0, undefined)).toEqual({});
        expect(timelineTestsOf(callTests, undefined, undefined)).toEqual({});
    });
});

describe('pageContainingCall with call tests', () => {
    const run: RunSummary = {
        schemaVersion: 1,
        language: 'java',
        targets: [{ targetId: 0, signature: 'T.m()', captured: [] }],
        status: 'ok',
        createdAt: '2026-11-28T12:00:00Z',
    };
    const call = (callIndex: number): RecordedCall => ({
        callIndex,
        target: 0,
        entry: {},
        exit: {},
        outcome: { kind: 'returned' },
    });

    it('puts the test of each call on its row', () => {
        const trace = { schemaVersion: 1, calls: [call(0), call(1)] };
        const callTests = callTestsByCallIndex([testOf('T#a', [1])], noResults, noneRunning);
        const rows = pageContainingCall(trace, run, 0, callTests).rows;
        expect(rows.map((row) => row.test?.testId)).toEqual([undefined, 'T#a']);
        expect('test' in rows[0]).toBe(false);
    });
});
