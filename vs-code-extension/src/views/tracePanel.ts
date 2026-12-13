import * as vscode from 'vscode';
import { buildOpenedRun, loadTraceOfRun } from '../runs/activeRunLoader';
import { isSamePath, type OpenableRunNode } from '../runs/discovery';
import type { TraceLoad } from '../runs/traceJsonLoader';
import type {
    ExtensionToWebviewMessage,
    WebviewToExtensionMessage,
} from '../model/tracePanelMessages';
import { contextKeys, setContextKey } from './contextKeys';
import { traceWebviewHtml } from './tracePanelHtml';
import type { TimelineChange, TraceTimeline } from './traceTimeline';

/**
 * The Trace panel in the editor area: shows the active run and its recorded calls in one webview.
 * There is at most one panel; opening another run replaces what it shows. The page of calls and the selected call are
 * kept in `timeline`; the panel passes the webview's requests to it and sends its changes to the webview.
 */
export class TracePanel implements vscode.Disposable {
    private panel: vscode.WebviewPanel | undefined;

    /** Messages posted before the webview says `ready` are lost, so they wait until then. */
    private webviewReady = false;

    /** The latest message about the active run, sent again when the webview (re)starts. */
    private latestRunMessage: ExtensionToWebviewMessage | undefined;

    /** The run directory of the run the panel shows or is loading. */
    private shownRunPath: string | undefined;

    /**
     * Checked when a trace read finishes, so a slow read of an earlier run doesn't replace a later one. Also sent to the
     * webview as `openId`, so page requests and answers can be matched to the opening they belong to.
     */
    private latestOpenRequestId = 0;

    private readonly timelineSubscription: vscode.Disposable;

    private readonly runTestOfCallEmitter = new vscode.EventEmitter<number>();

    /** The webview asked to run the test of the call with this `callIndex` in the active run. */
    readonly onDidRequestRunTestOfCall = this.runTestOfCallEmitter.event;

    constructor(
        private readonly extensionUri: vscode.Uri,
        private readonly timeline: TraceTimeline,
    ) {
        this.timelineSubscription = timeline.onDidChange((change) => this.sendTimeline(change));
    }

    /**
     * Makes `run` the active run: shows the panel and the run's calls once its trace is read. Returns the trace, or
     * `undefined` when another run was opened while it was read.
     */
    async openRun(run: OpenableRunNode): Promise<TraceLoad | undefined> {
        const requestId = ++this.latestOpenRequestId;
        this.timeline.clear();
        this.showOrCreatePanel(run.name);
        this.shownRunPath = run.path;
        this.sendRunMessage({ type: 'loadingRun', runName: run.name });

        let trace: TraceLoad;
        try {
            trace = await loadTraceOfRun(run);
        } catch (e) {
            trace = { ok: false, reason: `Cannot read the trace: ${(e as Error).message}` };
        }
        if (requestId === this.latestOpenRequestId) {
            const timeline = trace.ok
                ? this.timeline.open(requestId, run.path, trace.trace, run.load.run)
                : undefined;
            this.sendRunMessage({
                type: 'runOpened',
                openId: requestId,
                run: buildOpenedRun(run, trace),
                timeline,
            });
            return trace;
        }
        return undefined;
    }

    /** Closes the panel if it shows the run in `runPath`, e.g. before that run is recorded again. */
    closeIfShowingRun(runPath: string): void {
        if (this.shownRunPath !== undefined && isSamePath(this.shownRunPath, runPath)) {
            this.latestOpenRequestId++;
            this.panel?.dispose();
        }
    }

    focus(): void {
        this.panel?.reveal(undefined, false);
    }

    dispose(): void {
        this.timelineSubscription.dispose();
        this.runTestOfCallEmitter.dispose();
        this.panel?.dispose();
    }

    private showOrCreatePanel(runName: string): void {
        if (this.panel) {
            this.panel.title = `Trace: ${runName}`;
            this.panel.reveal(undefined, true);
            return;
        }
        const panel = vscode.window.createWebviewPanel(
            'autoDebugger.trace',
            `Trace: ${runName}`,
            { viewColumn: vscode.ViewColumn.Active, preserveFocus: true },
            {
                enableScripts: true,
                // Keeps the selected call and the scroll position when the user switches to another tab.
                retainContextWhenHidden: true,
                localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist')],
            },
        );
        panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'icon.svg');
        panel.webview.html = traceWebviewHtml(panel.webview, this.extensionUri);
        panel.webview.onDidReceiveMessage((message: WebviewToExtensionMessage) => {
            switch (message?.type) {
                case 'ready':
                    this.webviewReady = true;
                    // A reloaded page may not have sent `blur`; it sends `focusChanged` again if it has the focus.
                    void setContextKey(contextKeys.traceFocused, false);
                    if (this.latestRunMessage) {
                        void panel.webview.postMessage(this.latestRunMessage);
                    }
                    break;
                case 'showCallPage':
                    this.timeline.showPageOfCall(message.openId, message.callIndex);
                    break;
                case 'selectCall':
                    this.timeline.selectCall(message.openId, message.callIndex);
                    break;
                case 'stepCall':
                    if (message.openId === this.latestOpenRequestId) {
                        this.timeline.step(message.delta);
                    }
                    break;
                case 'runTestOfCall':
                    if (message.openId === this.latestOpenRequestId) {
                        this.runTestOfCallEmitter.fire(message.callIndex);
                    }
                    break;
                case 'focusChanged':
                    void setContextKey(contextKeys.traceFocused, message.focused);
                    break;
            }
        });
        panel.onDidChangeViewState(({ webviewPanel }) => {
            if (!webviewPanel.active) {
                void setContextKey(contextKeys.traceFocused, false);
            }
        });
        panel.onDidDispose(() => {
            this.panel = undefined;
            this.webviewReady = false;
            this.latestRunMessage = undefined;
            this.shownRunPath = undefined;
            this.timeline.clear();
            void setContextKey(contextKeys.traceFocused, false);
        });
        this.panel = panel;
    }

    /**
     * Posts `message` if the webview is ready, and keeps it in `latestRunMessage` to send again on `ready`.
     */
    private sendRunMessage(message: ExtensionToWebviewMessage): void {
        if (!this.panel) {
            return;
        }
        this.latestRunMessage = message;
        if (this.webviewReady) {
            void this.panel.webview.postMessage(message);
        }
    }

    /** Sends a new page or selection to the webview. */
    private sendTimeline({ openId, timeline }: TimelineChange): void {
        if (
            this.latestRunMessage?.type === 'runOpened' &&
            this.latestRunMessage.openId === openId
        ) {
            this.latestRunMessage = { ...this.latestRunMessage, timeline };
        }
        if (this.panel && this.webviewReady) {
            void this.panel.webview.postMessage({
                type: 'timelineChanged',
                openId,
                timeline,
            } satisfies ExtensionToWebviewMessage);
        }
    }
}
