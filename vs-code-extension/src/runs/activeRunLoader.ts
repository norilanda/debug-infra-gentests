import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { callOutcomeKind, thrownException } from '../model/callOutcome';
import { contractFileNames } from '../model/constants';
import type { RunSummary } from '../model/run';
import type { GeneratedTests } from '../model/tests';
import type { RecordedCall, Trace } from '../model/trace';
import {
    CALL_PAGE_SIZE,
    type CallPage,
    type CallTest,
    type CallRow,
    type OpenedRun,
    type TimelineState,
} from '../model/tracePanelMessages';
import { entryArgumentsAsShortText } from '../model/valueFormatting';
import { fileExists, type OpenableRunNode } from './discovery';
import { readResultsJson, resultsMismatchWithTests, type ResultsLoad } from './resultsJsonLoader';
import { readTestsJson, testsMismatchWithTrace, type TestsLoad } from './testsJsonLoader';
import { readTraceJson, type TraceLoad } from './traceJsonLoader';

/** Reads the trace of `run` and checks it against its run.json. */
export async function loadTraceOfRun(run: OpenableRunNode): Promise<TraceLoad> {
    const tracePath = join(run.path, contractFileNames.trace);
    if (!(await fileExists(tracePath))) {
        return {
            ok: false,
            reason: `The run directory has no ${contractFileNames.trace}. The recorded calls cannot be shown.`,
        };
    }
    const traceLoad = await readTraceJson(tracePath);
    if (!traceLoad.ok) {
        return traceLoad;
    }
    const targetMismatch = traceMismatchWithRun(traceLoad.trace, run.load.run);
    return targetMismatch ? { ok: false, reason: targetMismatch } : traceLoad;
}

/**
 * Reads the tests of `run` and checks them against its trace, if the trace could be read. `undefined` when the run has
 * no tests.json, e.g. when test generation failed.
 */
export async function loadTestsOfRun(
    run: OpenableRunNode,
    trace: TraceLoad,
): Promise<TestsLoad | undefined> {
    const testsPath = join(run.path, contractFileNames.tests);
    if (!(await fileExists(testsPath))) {
        return undefined;
    }

    const testsLoad = await readTestsJson(testsPath);
    if (!testsLoad.ok || !trace.ok) {
        return testsLoad;
    }

    const callMismatch = testsMismatchWithTrace(testsLoad.tests, trace.trace);
    return callMismatch ? { ok: false, reason: callMismatch } : testsLoad;
}

/**
 * Reads the results of `run` and checks them against its tests. `undefined` when the run has no results.json, e.g.
 * when no test has been executed yet.
 */
export async function loadResultsOfRun(
    run: OpenableRunNode,
    tests: GeneratedTests,
): Promise<ResultsLoad | undefined> {
    const resultsPath = join(run.path, contractFileNames.results);
    if (!(await fileExists(resultsPath))) {
        return undefined;
    }

    const resultsLoad = await readResultsJson(resultsPath);
    if (!resultsLoad.ok) {
        return resultsLoad;
    }

    const testMismatch = resultsMismatchWithTests(resultsLoad.results, tests);
    return testMismatch ? { ok: false, reason: testMismatch } : resultsLoad;
}

/**
 * The last change time and size of tests.json and results.json in `runPath`, e.g. `1765372000123:2048|missing`.
 * Compared with an earlier value to tell whether either file was written, created or deleted since.
 */
export async function testsAndResultsFileVersions(runPath: string): Promise<string> {
    const fileVersions = await Promise.all(
        [contractFileNames.tests, contractFileNames.results].map((fileName) =>
            fileVersion(join(runPath, fileName)),
        ),
    );
    return fileVersions.join('|');
}

/** The last change time and size of the file, e.g. `1765372000123:2048`, or `missing`; compared like the above. */
export async function fileVersion(path: string): Promise<string> {
    try {
        const { mtimeMs, size } = await stat(path);
        return `${mtimeMs}:${size}`;
    } catch {
        return 'missing';
    }
}

/**
 * Checks that each call's `target` is a target listed in run.json. Returns an error for the first call that isn't,
 * or `undefined`. The trace.json loader can't check this: it doesn't read run.json.
 */
export function traceMismatchWithRun(trace: Trace, run: RunSummary): string | undefined {
    const call = trace.calls.find((c) => c.target >= run.targets.length);
    if (call) {
        return (
            `Call ${call.callIndex} in ${contractFileNames.trace} is to target ${call.target}, ` +
            `but ${contractFileNames.run} lists ${run.targets.length} target(s)`
        );
    }
    return undefined;
}

/** What the Trace panel is sent when `run` becomes the active run. */
export function buildOpenedRun(run: OpenableRunNode, trace: TraceLoad): OpenedRun {
    return {
        name: run.name,
        path: run.path,
        summary: run.load.run,
        trace: trace.ok
            ? { ok: true, callCount: trace.trace.calls.length }
            : { ok: false, reason: trace.reason },
    };
}

/**
 * The timeline with the call `callIndex` selected and its page shown.
 */
export function timelineSelectingCall(
    trace: Trace,
    run: RunSummary,
    callIndex: number,
    shownPage?: CallPage,
    callTests?: ReadonlyMap<number, CallTest>,
): TimelineState {
    const callCount = trace.calls.length;
    if (callCount === 0) {
        return { page: pageContainingCall(trace, run, 0, callTests) };
    }

    const selectedCallIndex = Math.min(Math.max(callIndex, 0), callCount - 1);
    const shownPageHoldsCall =
        shownPage !== undefined &&
        selectedCallIndex >= shownPage.firstCallIndex &&
        selectedCallIndex < shownPage.firstCallIndex + shownPage.rows.length;
    const page = shownPageHoldsCall
        ? shownPage
        : pageContainingCall(trace, run, selectedCallIndex, callTests);

    return { page, selectedCall: trace.calls[selectedCallIndex] };
}

/**
 * The page of calls that holds `callIndex`: the first page when `callIndex` is negative, the last page when it is past
 * the end. Each row gets its call's test from `callTests`, if given.
 */
export function pageContainingCall(
    trace: Trace,
    run: RunSummary,
    callIndex: number,
    callTests?: ReadonlyMap<number, CallTest>,
): CallPage {
    const lastIndex = Math.max(trace.calls.length - 1, 0);
    const clampedIndex = Math.min(Math.max(callIndex, 0), lastIndex);
    const firstCallIndex = clampedIndex - (clampedIndex % CALL_PAGE_SIZE);

    const rows = trace.calls
        .slice(firstCallIndex, firstCallIndex + CALL_PAGE_SIZE)
        .map((call) => callRow(call, run, callTests?.get(call.callIndex)));

    return { firstCallIndex, rows };
}

function callRow(call: RecordedCall, run: RunSummary, test: CallTest | undefined): CallRow {
    const row: CallRow = {
        callIndex: call.callIndex,
        target: call.target,
        outcome: callOutcomeKind(call),
        argumentSummary: entryArgumentsAsShortText(call, run),
    };
    const exception = thrownException(call, run);
    if (exception) {
        row.exception = exception;
    }
    if (test) {
        row.test = test;
    }
    return row;
}
