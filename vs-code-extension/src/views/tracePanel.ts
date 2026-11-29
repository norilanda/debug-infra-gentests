import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { buildOpenedRun, loadTraceOfRun } from '../runs/activeRunLoader';
import type { OpenableRunNode } from '../runs/discovery';
import type { TraceLoad } from '../runs/traceJsonLoader';
import type {
    ExtensionToWebviewMessage,
    WebviewToExtensionMessage,
} from '../model/tracePanelMessages';

/**
 * The Trace panel in the editor area: shows the active run and its recorded calls in one webview.
 * There is at most one panel; opening another run replaces what it shows.
 */
export class TracePanel implements vscode.Disposable {
    private panel: vscode.WebviewPanel | undefined;

    /** Messages posted before the webview says `ready` are lost, so they wait until then. */
    private webviewReady = false;

    /** The latest message about the active run, sent again when the webview (re)starts. */
    private latestRunMessage: ExtensionToWebviewMessage | undefined;

    /** Checked when a trace read finishes, so a slow read of an earlier run doesn't replace a later one. */
    private latestOpenRequestId = 0;

    constructor(private readonly extensionUri: vscode.Uri) {}

    /** Makes `run` the active run: shows the panel and the run's calls once its trace is read. */
    async openRun(run: OpenableRunNode): Promise<void> {
        const requestId = ++this.latestOpenRequestId;
        this.showOrCreatePanel(run.name);
        this.sendRunMessage({ type: 'loadingRun', runName: run.name });

        let trace: TraceLoad;
        try {
            trace = await loadTraceOfRun(run);
        } catch (e) {
            trace = { ok: false, reason: `Cannot read the trace: ${(e as Error).message}` };
        }
        if (requestId === this.latestOpenRequestId) {
            this.sendRunMessage({ type: 'runOpened', run: buildOpenedRun(run, trace) });
        }
    }

    dispose(): void {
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
        panel.webview.html = this.webviewHtml(panel.webview);
        panel.webview.onDidReceiveMessage((message: WebviewToExtensionMessage) => {
            if (message?.type === 'ready') {
                this.webviewReady = true;
                if (this.latestRunMessage) {
                    void panel.webview.postMessage(this.latestRunMessage);
                }
            }
        });
        panel.onDidDispose(() => {
            this.panel = undefined;
            this.webviewReady = false;
            this.latestRunMessage = undefined;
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

    private webviewHtml(webview: vscode.Webview): string {
        const distFileUri = (file: string) =>
            webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'dist', file));
        const nonce = randomBytes(16).toString('hex');
        // Only the bundled script and stylesheet may load; no inline scripts, no network.
        const csp = [
            "default-src 'none'",
            `style-src ${webview.cspSource}`,
            `font-src ${webview.cspSource}`,
            `script-src 'nonce-${nonce}'`,
        ].join('; ');
        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="${csp}">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="stylesheet" href="${distFileUri('webview.css')}">
    <title>Trace</title>
</head>
<body>
    <div id="app"></div>
    <script nonce="${nonce}" src="${distFileUri('webview.js')}"></script>
</body>
</html>`;
    }
}
