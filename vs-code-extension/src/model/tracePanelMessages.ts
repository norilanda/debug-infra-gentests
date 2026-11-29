/**
 * Messages between the extension and the webview of the Trace panel. The extension reads the run's files; the webview
 * only shows what it is sent: the run summary and the first page of calls. This file holds types only, so both
 * bundles (extension and webview) can import it.
 */

import type { Outcome } from './trace';

/** How many calls the timeline shows at once. */
export const CALL_PAGE_SIZE = 500;

/** How a call ended, as the timeline shows it */
export type CallOutcomeKind = Outcome['kind'] | 'didNotFinish' | 'notRecorded';

/** One call as a row of the timeline. */
export interface CallRow {
    callIndex: number;
    /** The `targetId` in run.json of the procedure this call is to. */
    target: number;
    outcome: CallOutcomeKind;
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

/** `loadingRun`: a run was selected and its trace is being read; `runOpened`: the trace was read (or failed to). */
export type ExtensionToWebviewMessage =
    { type: 'loadingRun'; runName: string } | { type: 'runOpened'; run: OpenedRun };

/** `ready`: the webview's script has started and listens for messages. Sent once per page load. */
export type WebviewToExtensionMessage = { type: 'ready' };
