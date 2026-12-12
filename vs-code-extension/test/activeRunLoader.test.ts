import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contractFileNames } from '../src/model/constants';
import type { RunSummary } from '../src/model/run';
import type { RecordedCall, Trace } from '../src/model/trace';
import { CALL_PAGE_SIZE } from '../src/model/tracePanelMessages';
import {
    pageContainingCall,
    loadResultsOfRun,
    loadTraceOfRun,
    buildOpenedRun,
    testsAndResultsFileVersions,
    timelineSelectingCall,
    traceMismatchWithRun,
} from '../src/runs/activeRunLoader';
import type { OpenableRunNode } from '../src/runs/discovery';
import { readRunJson } from '../src/runs/runJsonLoader';
import { examplesDir } from './helpers/schemaValidation';

const allContractFilesPresent = { trace: true, tests: true, results: true };

/** The run directory at `path` as a run row of the Runs view. */
async function loadRunNode(path: string): Promise<OpenableRunNode> {
    const load = await readRunJson(join(path, contractFileNames.run));
    if (!load.ok) {
        throw new Error(load.reason);
    }
    return { kind: 'run', name: path, path, load, files: allContractFilesPresent };
}

const loadExampleRunNode = (name: string) => loadRunNode(join(examplesDir, name));

const returnedCall = (callIndex: number, target = 0): RecordedCall => ({
    callIndex,
    target,
    entry: {},
    exit: {},
    outcome: { kind: 'returned' },
});
const traceOf = (calls: RecordedCall[]): Trace => ({ schemaVersion: 1, calls });
const traceWithReturnedCalls = (length: number) =>
    traceOf(Array.from({ length }, (_, i) => returnedCall(i)));

const runWithTargets = (count: number): RunSummary => ({
    schemaVersion: 1,
    language: 'java',
    targets: Array.from({ length: count }, (_, targetId) => ({
        targetId,
        signature: `T.m${targetId}()`,
        captured: [],
    })),
    status: 'ok',
    createdAt: '2026-11-28T12:00:00Z',
});

describe('loadTraceOfRun', () => {
    it.each(['divider', 'objects', 'account'])('reads the contract example %s', async (name) => {
        const load = await loadTraceOfRun(await loadExampleRunNode(name));
        expect(load.ok ? '' : load.reason).toBe('');
    });

    it('says what is missing when the run has no trace.json', async () => {
        const runDir = await mkdtemp(join(tmpdir(), 'run-without-trace-'));
        try {
            const runJson = contractFileNames.run;
            await copyFile(join(examplesDir, 'divider', runJson), join(runDir, runJson));
            const load = await loadTraceOfRun(await loadRunNode(runDir));
            expect(load.ok ? '' : load.reason).toContain('has no trace.json');
        } finally {
            await rm(runDir, { recursive: true, force: true });
        }
    });
});

describe('loadResultsOfRun', () => {
    it('is undefined when the run has no results.json', async () => {
        const runDir = await mkdtemp(join(tmpdir(), 'run-without-results-'));
        try {
            const runJson = contractFileNames.run;
            await copyFile(join(examplesDir, 'divider', runJson), join(runDir, runJson));
            const load = await loadResultsOfRun(await loadRunNode(runDir), {
                schemaVersion: 1,
                tests: [],
            });
            expect(load).toBeUndefined();
        } finally {
            await rm(runDir, { recursive: true, force: true });
        }
    });
});

describe('testsAndResultsFileVersions', () => {
    it('changes when results.json is created or rewritten, and only then', async () => {
        const runDir = await mkdtemp(join(tmpdir(), 'run-file-versions-'));
        try {
            const resultsPath = join(runDir, contractFileNames.results);
            const withoutResults = await testsAndResultsFileVersions(runDir);
            expect(await testsAndResultsFileVersions(runDir)).toBe(withoutResults);

            await writeFile(resultsPath, '{"schemaVersion":1,"results":[]}');
            const withResults = await testsAndResultsFileVersions(runDir);
            expect(withResults).not.toBe(withoutResults);

            await writeFile(resultsPath, '{"schemaVersion":1,"results":[ ]}');
            expect(await testsAndResultsFileVersions(runDir)).not.toBe(withResults);
        } finally {
            await rm(runDir, { recursive: true, force: true });
        }
    });
});

describe('traceMismatchWithRun', () => {
    it('accepts calls to every listed target', () => {
        const trace = traceOf([returnedCall(0, 0), returnedCall(1, 1)]);
        expect(traceMismatchWithRun(trace, runWithTargets(2))).toBeUndefined();
    });

    it('names the first call to a target run.json does not list', () => {
        const trace = traceOf([returnedCall(0, 0), returnedCall(1, 2), returnedCall(2, 3)]);
        expect(traceMismatchWithRun(trace, runWithTargets(2))).toBe(
            'Call 1 in trace.json is to target 2, but run.json lists 2 target(s)',
        );
    });
});

describe('pageContainingCall', () => {
    it('returns an empty first page for a trace without calls', () => {
        expect(pageContainingCall(traceOf([]), runWithTargets(1), 0)).toEqual({
            firstCallIndex: 0,
            rows: [],
        });
    });

    const callCount = 1234;
    const lastPageStart = Math.floor((callCount - 1) / CALL_PAGE_SIZE) * CALL_PAGE_SIZE;
    const lastPageLength = callCount - lastPageStart;

    it.each([
        [CALL_PAGE_SIZE - 1, 0, CALL_PAGE_SIZE],
        [CALL_PAGE_SIZE, CALL_PAGE_SIZE, CALL_PAGE_SIZE],
        [callCount - 1, lastPageStart, lastPageLength],
        [99999, lastPageStart, lastPageLength],
        [-5, 0, CALL_PAGE_SIZE],
    ])(
        'the page holding call %i starts at %i and has %i calls',
        (index, firstCallIndex, length) => {
            const page = pageContainingCall(
                traceWithReturnedCalls(callCount),
                runWithTargets(1),
                index,
            );
            expect(page.firstCallIndex).toBe(firstCallIndex);
            expect(page.rows).toHaveLength(length);
            expect(page.rows[0].callIndex).toBe(firstCallIndex);
        },
    );

    it('tells returned, thrown, unfinished and unrecorded outcomes apart', () => {
        const trace = traceOf([
            returnedCall(0),
            {
                callIndex: 1,
                target: 0,
                entry: {},
                exit: {},
                outcome: { kind: 'threw', exception: 'E' },
            },
            { callIndex: 2, target: 0, entry: {}, exit: null },
            { callIndex: 3, target: 0, entry: {} },
        ]);
        expect(pageContainingCall(trace, runWithTargets(1), 0).rows.map((r) => r.outcome)).toEqual([
            'returned',
            'threw',
            'didNotFinish',
            'notRecorded',
        ]);
    });

    it('leaves out the message of an exception that has none', () => {
        const trace = traceOf([
            {
                callIndex: 0,
                target: 0,
                entry: {},
                exit: {},
                outcome: { kind: 'threw', exception: 'E', message: null },
            },
        ]);
        expect(pageContainingCall(trace, runWithTargets(1), 0).rows[0].exception).toEqual({
            type: 'E',
            shownType: 'E',
        });
    });

    it('builds the rows of the account example', async () => {
        const run = await loadExampleRunNode('account');
        const load = await loadTraceOfRun(run);
        if (!load.ok) {
            throw new Error(load.reason);
        }
        // Only the arguments are summarized, not the fields `balance` and `overdraftLimit`.
        expect(pageContainingCall(load.trace, run.load.run, 0).rows).toEqual([
            { callIndex: 0, target: 0, outcome: 'returned', argumentSummary: '100' },
            { callIndex: 1, target: 1, outcome: 'returned', argumentSummary: '30' },
            { callIndex: 2, target: 0, outcome: 'returned', argumentSummary: '50' },
            {
                callIndex: 3,
                target: 1,
                outcome: 'threw',
                argumentSummary: '200',
                exception: {
                    type: 'java.lang.IllegalStateException',
                    shownType: 'IllegalStateException',
                    message: 'Insufficient funds',
                },
            },
            { callIndex: 4, target: 0, outcome: 'didNotFinish', argumentSummary: '10' },
        ]);
    });
});

describe('buildOpenedRun', () => {
    it('sends the run summary and the call count of the account example', async () => {
        const run = await loadExampleRunNode('account');
        const opened = buildOpenedRun(run, await loadTraceOfRun(run));
        expect(opened.summary.targets).toHaveLength(2);
        expect(opened.trace).toEqual({ ok: true, callCount: 5 });
    });
});

describe('timelineSelectingCall', () => {
    const run = runWithTargets(1);
    const trace = traceWithReturnedCalls(600);

    it('selects nothing in a trace without calls', () => {
        expect(timelineSelectingCall(traceOf([]), run, 0)).toEqual({
            page: { firstCallIndex: 0, rows: [] },
        });
    });

    it.each([
        [-1, 0],
        [600, 599],
    ])(
        'selects call %i as the nearest call %i, so a step past an end stays there',
        (index, selected) => {
            expect(timelineSelectingCall(trace, run, index).selectedCall?.callIndex).toBe(selected);
        },
    );

    it('keeps the shown page when it holds the call', () => {
        const shownPage = pageContainingCall(trace, run, 0);
        expect(timelineSelectingCall(trace, run, 5, shownPage).page).toBe(shownPage);
    });

    it('steps from the last call of a page onto the next page', () => {
        const shownPage = pageContainingCall(trace, run, 0);
        const timeline = timelineSelectingCall(trace, run, CALL_PAGE_SIZE, shownPage);
        expect(timeline.selectedCall).toBe(trace.calls[CALL_PAGE_SIZE]);
        expect(timeline.page.firstCallIndex).toBe(CALL_PAGE_SIZE);
    });
});
