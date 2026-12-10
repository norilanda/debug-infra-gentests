import * as vscode from 'vscode';
import { RunTestsCommandRunner } from './backend/runTestsCommandRunner';
import { outputRootSetting, saveOutputRoot } from './settings';
import { RunTestsController } from './views/runTestsController';
import { isOpenableRun, RunsTreeProvider, type RunsTreeNode } from './views/runsTree';
import { TracePanel } from './views/tracePanel';
import { TraceTimeline } from './views/traceTimeline';

export function activate(context: vscode.ExtensionContext): void {
    const runs = new RunsTreeProvider();
    const runsView = vscode.window.createTreeView('autoDebugger.runs', { treeDataProvider: runs });
    const timeline = new TraceTimeline();
    const tracePanel = new TracePanel(context.extensionUri, timeline);
    const runTests = new RunTestsController();
    const runTestsCommand = new RunTestsCommandRunner();

    /**
     * Makes the run of `node` the active run: its calls in the Trace panel, then its tests in the Testing view. Rows
     * that aren't readable runs are ignored.
     */
    const openTrace = async (node: RunsTreeNode | undefined) => {
        if (node && isOpenableRun(node)) {
            const trace = await tracePanel.openRun(node);
            if (trace) {
                await runTests.showTestsOfRun(node, trace);
            }
        }
    };

    context.subscriptions.push(
        runsView,
        tracePanel,
        timeline,
        runTests,
        runTestsCommand,
        runTestsCommand.onDidFinishRunTests((runPath) => void runTests.reloadTestsOfRun(runPath)),
        // Selecting a run makes it the active run. Selecting the already selected run fires nothing, so the
        // Open Trace action is there to reopen a closed panel.
        runsView.onDidChangeSelection((e) => void openTrace(e.selection[0])),
        vscode.commands.registerCommand('autoDebugger.openTrace', openTrace),
        vscode.commands.registerCommand(
            'autoDebugger.showTestsOfRun',
            async (node: RunsTreeNode) => {
                if (!isOpenableRun(node)) {
                    return;
                }
                if (!runTests.isShowingTestsOf(node)) {
                    await openTrace(node);
                }
                await runTests.revealTestsInTestingView();
            },
        ),
        vscode.commands.registerCommand('autoDebugger.stepBack', () => timeline.step(-1)),
        vscode.commands.registerCommand('autoDebugger.stepForward', () => timeline.step(1)),
        vscode.commands.registerCommand('autoDebugger.moveToCall', async () => {
            if (await timeline.moveToCall()) {
                tracePanel.focus();
            }
        }),
        vscode.commands.registerCommand('autoDebugger.refreshRuns', () => runs.refresh()),
        vscode.commands.registerCommand('autoDebugger.setOutputRoot', async () => {
            if (await setOutputRoot()) {
                runs.refresh();
            }
        }),
        vscode.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration(outputRootSetting)) {
                runs.refresh();
            }
        }),
    );
}

export function deactivate(): void {}

/** Asks for a folder and stores it as the output root. Returns whether a folder was picked. */
async function setOutputRoot(): Promise<boolean> {
    const picked = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: 'Use as Output Root',
    });
    if (!picked?.[0]) {
        return false;
    }
    await saveOutputRoot(picked[0].fsPath);
    return true;
}
