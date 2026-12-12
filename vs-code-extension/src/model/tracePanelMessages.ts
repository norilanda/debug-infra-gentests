/**
 * Messages between the extension and the webview of the Trace panel. The extension reads the run's files; the webview
 * only shows what it is sent: the run summary, one page of calls at a time with their tests, and the selected call. This file holds types
 * and constants only, so both bundles (extension and webview) can import it.
 */

import type { ShownTestState } from './results';
import type { RunSummary } from './run';
import type { Outcome, RecordedCall } from './trace';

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
    /** Absent when no test repeats the call, or when the run's tests aren't known (`TimelineState.tests` is absent). */
    test?: CallTest;
}

/** The state of a call's test: its last result, `notRun` when it has none, or `running`. */
export type CallTestState = ShownTestState | 'notRun' | 'running';

/** The test that repeats a call. */
export interface CallTest {
    testId: string;
    /** As the Testing view shows it, e.g. `testDivide_Scenario1`. */
    name: string;
    state: CallTestState;
    /** The first line of the failure message, for the tooltip. */
    message?: string;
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

/**
 * The page of calls on screen and the selected call. The selected call need not be on that page: moving between pages
 * keeps the selection, stepping and moving to a call show the page of the call they select.
 */
export interface TimelineState {
    page: CallPage;
    /** Sent with its snapshots, for the inspector. Absent when the trace has no calls. */
    selectedCall?: RecordedCall;
    /** Absent while the run's tests are read, or when it has no readable tests.json: then no call shows a test. */
    tests?: TimelineTests;
}

/** What the timeline shows about tests besides each row's test. */
export interface TimelineTests {
    /** The test that repeats the selected call, for the inspector; absent when none does. */
    selectedCallTest?: CallTest;
    /** Why no test can be run now, e.g. tests are already running; absent when tests can be run. */
    cannotRunReason?: string;
}

/** What the Trace panel shows about the active run. */
export interface OpenedRun {
    /** The run directory's name, as the Runs view labels it. */
    name: string;
    path: string;
    /** The run.json; the inspector needs its `captured` and `typeNames`. */
    summary: RunSummary;
    trace: { ok: true; callCount: number } | { ok: false; reason: string };
}

/**
 * `loadingRun`: a run was selected and its trace is being read; `runOpened`: the trace was read (or failed to), with
 * `timeline` present when it was read; `timelineChanged`: another page was shown or another call selected.
 */
export type ExtensionToWebviewMessage =
    | { type: 'loadingRun'; runName: string }
    | { type: 'runOpened'; openId: number; run: OpenedRun; timeline?: TimelineState }
    | { type: 'timelineChanged'; openId: number; timeline: TimelineState };

/**
 * `ready`: the webview's script has started and listens for messages. Sent once per page load.
 * `showCallPage`: asks for the page of calls that holds `callIndex`; the selection stays.
 * `selectCall`: selects the call `callIndex` and shows its page (a click on a row, a step or a Move to Call in the panel).
 * `stepCall`: selects the call `delta` calls from the selected one. Relative, so quick clicks each step once.
 * `runTestOfCall`: runs the test that repeats the call `callIndex`.
 * `focusChanged`: the webview got or lost the keyboard focus; the keyboard shortcuts work only while it has it.
 */
export type WebviewToExtensionMessage =
    | { type: 'ready' }
    | { type: 'showCallPage'; openId: number; callIndex: number }
    | { type: 'selectCall'; openId: number; callIndex: number }
    | { type: 'stepCall'; openId: number; delta: number }
    | { type: 'runTestOfCall'; openId: number; callIndex: number }
    | { type: 'focusChanged'; focused: boolean };
