import * as vscode from 'vscode';
import type { RunTestsCommandRunner } from '../backend/runTestsCommandRunner';
import { formatCount } from '../helpers';
import { parseCallIndex } from '../model/callIndexInput';
import { callTestsByCallIndex, timelineTestsOf } from '../model/callTests';
import type { RunSummary } from '../model/run';
import type { Trace } from '../model/trace';
import type { CallTest, TimelineState, TimelineTests } from '../model/tracePanelMessages';
import { pageContainingCall, timelineSelectingCall } from '../runs/activeRunLoader';
import { contextKeys, setContextKey } from './contextKeys';
import type { TestStatesOfRun } from './runTestsController';

/** A new timeline state of the opening `openId`. */
export interface TimelineChange {
    openId: number;
    timeline: TimelineState;
}

/**
 * The timeline of the active run: its trace, the page of calls on screen, the selected call and the test of each call.
 */
export class TraceTimeline implements vscode.Disposable {
    /**
     * The trace of the active run, kept so pages of calls can be sent without reading trace.json again, and the
     * timeline state the webview shows. `openId` is the opening of the run in the Trace panel. `callTests` is absent
     * until the run's tests are read, or when they can't be.
     */
    private active:
        | {
              openId: number;
              runPath: string;
              trace: Trace;
              run: RunSummary;
              timeline: TimelineState;
              callTests?: Map<number, CallTest>;
          }
        | undefined;

    private readonly changeEmitter = new vscode.EventEmitter<TimelineChange>();

    readonly onDidChange = this.changeEmitter.event;

    constructor(private readonly runTestsCommand: RunTestsCommandRunner) {}

    open(openId: number, runPath: string, trace: Trace, run: RunSummary): TimelineState {
        const timeline = timelineSelectingCall(trace, run, 0);
        this.active = { openId, runPath, trace, run, timeline };
        this.updateContextKeys();
        return timeline;
    }

    /** Shows the test of each call and its state, if `testStates` are of the active run. */
    showTestStates(testStates: TestStatesOfRun): void {
        const active = this.active;
        if (active?.runPath !== testStates.runPath) {
            return;
        }
        active.callTests = testStates.tests
            ? callTestsByCallIndex(
                  testStates.tests,
                  testStates.resultsByTestId,
                  testStates.runningTestIds,
              )
            : undefined;
        this.showTestsAgain();
    }

    /** Sends the tests again, e.g. when a test run starts or ends, so whether they can be run is up to date. */
    showTestsAgain(): void {
        const active = this.active;
        if (!active) {
            return;
        }
        const { page } = active.timeline;
        this.storeTimelineAndNotify({
            ...active.timeline,
            page: pageContainingCall(
                active.trace,
                active.run,
                page.firstCallIndex,
                active.callTests,
            ),
        });
    }

    /** The run path and the testId of the test that repeats the call `callIndex` of the active run, if one does. */
    testOfCall(callIndex: number): { runPath: string; testId: string } | undefined {
        const active = this.active;
        const testId = active?.callTests?.get(callIndex)?.testId;
        const callHasTest = active !== undefined && testId !== undefined;
        return callHasTest ? { runPath: active.runPath, testId } : undefined;
    }

    get selectedCallIndex(): number | undefined {
        return this.active?.timeline.selectedCall?.callIndex;
    }

    clear(): void {
        this.active = undefined;
        this.updateContextKeys();
    }

    showPageOfCall(openId: number, callIndex: number): void {
        const active = this.active;
        if (active?.openId !== openId) {
            return;
        }
        const page = pageContainingCall(active.trace, active.run, callIndex, active.callTests);
        this.storeTimelineAndNotify({ ...active.timeline, page });
    }

    selectCall(openId: number, callIndex: number): void {
        const active = this.active;
        if (active?.openId !== openId) {
            return;
        }
        this.storeTimelineAndNotify(
            timelineSelectingCall(
                active.trace,
                active.run,
                callIndex,
                active.timeline.page,
                active.callTests,
            ),
        );
    }

    step(delta: number): void {
        const selected = this.active?.timeline.selectedCall?.callIndex;
        if (this.active && selected !== undefined) {
            this.selectCall(this.active.openId, selected + delta);
        }
    }

    async moveToCall(): Promise<boolean> {
        const active = this.active;
        const callCount = active?.trace.calls.length ?? 0;

        if (!active || callCount === 0) {
            void vscode.window.showInformationMessage('Open a run with recorded calls first.');
            return false;
        }

        const typed = await vscode.window.showInputBox({
            title: 'Move to Call',
            prompt: `Call index, 0 to ${formatCount(callCount - 1)}`,
            value: String(active.timeline.selectedCall?.callIndex ?? 0),
            validateInput: (text) => {
                const parsed = parseCallIndex(text, callCount);
                return parsed.ok ? undefined : parsed.reason;
            },
        });

        const parsed = typed === undefined ? undefined : parseCallIndex(typed, callCount);

        if (!parsed?.ok || this.active !== active) {
            return false;
        }
        this.selectCall(active.openId, parsed.callIndex);
        return true;
    }

    dispose(): void {
        this.changeEmitter.dispose();
    }

    /** Stores `timelineWithoutTests` with the tests added, and sends it. */
    private storeTimelineAndNotify(timelineWithoutTests: TimelineState): void {
        const active = this.active;
        if (!active) {
            return;
        }

        const timeline: TimelineState = { ...timelineWithoutTests };
        delete timeline.tests;
        const tests = this.timelineTests(timeline);
        if (tests) {
            timeline.tests = tests;
        }
        active.timeline = timeline;
        this.changeEmitter.fire({ openId: active.openId, timeline });
        this.updateContextKeys();
    }

    private timelineTests(timeline: TimelineState): TimelineTests | undefined {
        const active = this.active;
        if (!active?.callTests) {
            return undefined;
        }
        // Checked again when a run starts; here so the Run buttons are disabled instead of failing when clicked
        const cannotRun = this.runTestsCommand.cannotRunTestsReason(
            active.run.language,
            active.runPath,
        );
        return timelineTestsOf(
            active.callTests,
            timeline.selectedCall?.callIndex,
            cannotRun?.message,
        );
    }

    /** Enables or disables the Step, Move to Call and Run Test commands for the selected call. */
    private updateContextKeys(): void {
        const callCount = this.active?.trace.calls.length ?? 0;
        const selected = this.active?.timeline.selectedCall?.callIndex;
        const tests = this.active?.timeline.tests;

        void setContextKey(contextKeys.traceHasCalls, callCount > 0);
        void setContextKey(contextKeys.canStepBack, selected !== undefined && selected > 0);
        void setContextKey(
            contextKeys.canStepForward,
            selected !== undefined && selected < callCount - 1,
        );
        void setContextKey(
            contextKeys.canRunTestOfSelectedCall,
            tests?.selectedCallTest !== undefined && tests.cannotRunReason === undefined,
        );
    }
}
