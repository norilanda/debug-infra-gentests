/**
 * Messages between the extension and the webview of the Trace panel. The extension reads the run's files; the webview
 * only shows what it is sent: the run summary and one page of calls at a time. This file holds types and constants
 * only, so both bundles (extension and webview) can import it.
 */

import type { Outcome } from './trace';

/** How many calls the timeline shows at once. */
export const CALL_PAGE_SIZE = 250;

/** How a call ended, as the timeline shows it */
export type CallOutcomeKind = Outcome['kind'] | 'didNotFinish' | 'notRecorded';

/** One call as a row of the timeline. */
export interface CallRow {
    callIndex: number;
    /** The `targetId` in run.json of the procedure this call is to. */
    target: number;
    outcome: CallOutcomeKind;
    /** The exception when `outcome` is `threw`. */
    exception?: ThrownException;
    /** The entry values of the arguments on one line, e.g. `"a\nb", 0`. */
    argumentSummary: string;
}

/** An exception a call threw, as its timeline row shows it. */
export interface ThrownException {
    /** The type's full name, as trace.json gives it. */
    type: string;
    /** The type's display name from `typeNames` in run.json, or the full name when it has none. */
    shownType: string;
    message?: string;
}

/** Consecutive calls of the trace, from `firstCallIndex`, at most `CALL_PAGE_SIZE` of them. */
export interface CallPage {
    firstCallIndex: number;
    rows: CallRow[];
}

/** What the Trace panel shows about the active run. */
export interface OpenedRun {
    /** The run directory's name, as the Runs view labels it. */
    name: string;
    path: string;
    language: string;
    /** Signatures of the targets, by `targetId`. */
    targets: string[];
    status: 'ok' | 'failed';
    error?: string;
    trace: { ok: true; callCount: number; firstPage: CallPage } | { ok: false; reason: string };
}

/**
 * `loadingRun`: a run was selected and its trace is being read; `runOpened`: the trace was read (or failed to);
 * `callPage`: the page asked for with `showCallPage`.
 *
 * `openId` numbers each opening of a run. A page request and its answer carry it, so a page of the previous run, asked
 * for just before another run was opened, is not shown as a page of the new one.
 */
export type ExtensionToWebviewMessage =
    | { type: 'loadingRun'; runName: string }
    | { type: 'runOpened'; openId: number; run: OpenedRun }
    | { type: 'callPage'; openId: number; page: CallPage };

/**
 * `ready`: the webview's script has started and listens for messages. Sent once per page load.
 * `showCallPage`: asks for the page of calls that holds `callIndex`.
 */
export type WebviewToExtensionMessage =
    { type: 'ready' } | { type: 'showCallPage'; openId: number; callIndex: number };
