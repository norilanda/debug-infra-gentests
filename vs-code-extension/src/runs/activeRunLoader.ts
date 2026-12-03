import { join } from 'node:path';
import { contractFileNames } from '../model/constants';
import { displayType, type RunSummary } from '../model/run';
import type { RecordedCall, Trace } from '../model/trace';
import {
    CALL_PAGE_SIZE,
    type CallOutcomeKind,
    type CallPage,
    type CallRow,
    type OpenedRun,
    type TimelineState,
} from '../model/tracePanelMessages';
import { entryArgumentsAsShortText } from '../model/valueFormatting';
import { fileExists, type OpenableRunNode } from './discovery';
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
    const summary = run.load.run;
    return {
        name: run.name,
        path: run.path,
        language: summary.language,
        targets: summary.targets.map((t) => t.signature),
        status: summary.status,
        error: summary.error,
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
): TimelineState {
    const callCount = trace.calls.length;
    if (callCount === 0) {
        return { page: pageContainingCall(trace, run, 0) };
    }

    const selectedCallIndex = Math.min(Math.max(callIndex, 0), callCount - 1);
    const shownPageHoldsCall =
        shownPage !== undefined &&
        selectedCallIndex >= shownPage.firstCallIndex &&
        selectedCallIndex < shownPage.firstCallIndex + shownPage.rows.length;
    const page = shownPageHoldsCall ? shownPage : pageContainingCall(trace, run, selectedCallIndex);

    return { page, selectedCallIndex };
}

/**
 * The page of calls that holds `callIndex`: the first page when `callIndex` is negative, the last page when it is past
 * the end.
 */
export function pageContainingCall(trace: Trace, run: RunSummary, callIndex: number): CallPage {
    const lastIndex = Math.max(trace.calls.length - 1, 0);
    const clampedIndex = Math.min(Math.max(callIndex, 0), lastIndex);
    const firstCallIndex = clampedIndex - (clampedIndex % CALL_PAGE_SIZE);

    const rows = trace.calls
        .slice(firstCallIndex, firstCallIndex + CALL_PAGE_SIZE)
        .map((call) => callRow(call, run));

    return { firstCallIndex, rows };
}

function callRow(call: RecordedCall, run: RunSummary): CallRow {
    const row: CallRow = {
        callIndex: call.callIndex,
        target: call.target,
        outcome: callOutcomeKind(call),
        argumentSummary: entryArgumentsAsShortText(call, run),
    };
    if (call.outcome?.kind === 'threw') {
        const { exception, message } = call.outcome;
        row.exception = { type: exception, shownType: displayType(run, exception) };
        if (message) {
            row.exception.message = message;
        }
    }
    return row;
}

function callOutcomeKind(call: RecordedCall): CallOutcomeKind {
    if (call.outcome) {
        return call.outcome.kind;
    }
    // A call that didn't finish has `exit: null` and no outcome; without either the backend didn't record outcomes.
    return call.exit === null ? 'didNotFinish' : 'notRecorded';
}
