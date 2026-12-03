import * as vscode from 'vscode';
import { formatCount } from '../helpers';
import { parseCallIndex } from '../model/callIndexInput';
import type { RunSummary } from '../model/run';
import type { Trace } from '../model/trace';
import type { TimelineState } from '../model/tracePanelMessages';
import { pageContainingCall, timelineSelectingCall } from '../runs/activeRunLoader';
import { contextKeys, setContextKey } from './contextKeys';

/** A new timeline state of the opening `openId`. */
export interface TimelineChange {
    openId: number;
    timeline: TimelineState;
}

/**
 * The timeline of the active run: its trace, the page of calls on screen and the selected call.
 */
export class TraceTimeline implements vscode.Disposable {
    /**
     * The trace of the active run, kept so pages of calls can be sent without reading trace.json again, and the
     * timeline state the webview shows. `openId` is the opening of the run in the Trace panel.
     */
    private active:
        { openId: number; trace: Trace; run: RunSummary; timeline: TimelineState } | undefined;

    private readonly changeEmitter = new vscode.EventEmitter<TimelineChange>();

    readonly onDidChange = this.changeEmitter.event;

    open(openId: number, trace: Trace, run: RunSummary): TimelineState {
        const timeline = timelineSelectingCall(trace, run, 0);
        this.active = { openId, trace, run, timeline };
        this.updateContextKeys();
        return timeline;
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
        const page = pageContainingCall(active.trace, active.run, callIndex);
        this.storeTimelineAndNotify({ ...active.timeline, page });
    }

    selectCall(openId: number, callIndex: number): void {
        const active = this.active;
        if (active?.openId !== openId) {
            return;
        }
        this.storeTimelineAndNotify(
            timelineSelectingCall(active.trace, active.run, callIndex, active.timeline.page),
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

    private storeTimelineAndNotify(timeline: TimelineState): void {
        const active = this.active;
        if (!active) {
            return;
        }

        active.timeline = timeline;
        this.changeEmitter.fire({ openId: active.openId, timeline });
        this.updateContextKeys();
    }

    /** Enables or disables the Step and Move to Call commands for the selected call. */
    private updateContextKeys(): void {
        const callCount = this.active?.trace.calls.length ?? 0;
        const selected = this.active?.timeline.selectedCall?.callIndex;

        void setContextKey(contextKeys.traceHasCalls, callCount > 0);
        void setContextKey(contextKeys.canStepBack, selected !== undefined && selected > 0);
        void setContextKey(
            contextKeys.canStepForward,
            selected !== undefined && selected < callCount - 1,
        );
    }
}
