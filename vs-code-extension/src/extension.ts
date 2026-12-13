import * as vscode from 'vscode';
import { DescribeTargetCommandRunner } from './backend/describeTargetCommandRunner';
import { RecordCommandRunner } from './backend/recordCommandRunner';
import { RunTestsCommandRunner } from './backend/runTestsCommandRunner';
import { AddRecordingTargetCommand } from './recording/addRecordingTargetCommand';
import { RecordCommand } from './recording/recordCommand';
import { TargetsViewCommands } from './recording/targetsViewCommands';
import type { ConfigurationRow, TargetRow } from './recording/targetsViewRows';
import { isSamePath } from './runs/discovery';
import { backendsSetting, outputRootSetting, saveOutputRoot } from './settings';
import { RunTestsController } from './views/runTestsController';
import { isOpenableRun, RunsTreeProvider, type RunsTreeNode } from './views/runsTree';
import { TargetsTreeProvider } from './views/targetsTree';
import { TracePanel } from './views/tracePanel';
import { TraceTimeline } from './views/traceTimeline';

export function activate(context: vscode.ExtensionContext): void {
    const runs = new RunsTreeProvider();
    const runsView = vscode.window.createTreeView('autoDebugger.runs', { treeDataProvider: runs });
    const backendOutput = vscode.window.createOutputChannel('Auto Debugger');
    const recordCommand = new RecordCommandRunner(backendOutput);
    const runTestsCommand = new RunTestsCommandRunner(backendOutput, recordCommand);
    const describeTargetCommand = new DescribeTargetCommandRunner(backendOutput);
    const addRecordingTarget = new AddRecordingTargetCommand(describeTargetCommand);
    const targets = new TargetsTreeProvider();
    const targetsView = vscode.window.createTreeView('autoDebugger.targets', {
        treeDataProvider: targets,
    });
    targets.view = targetsView;
    const targetsViewCommands = new TargetsViewCommands(describeTargetCommand);
    const timeline = new TraceTimeline(runTestsCommand);
    const tracePanel = new TracePanel(context.extensionUri, timeline);
    const runTests = new RunTestsController(runTestsCommand);

    const runTestOfCall = async (callIndex: number | undefined) => {
        const test = callIndex === undefined ? undefined : timeline.testOfCall(callIndex);
        if (!test) {
            void vscode.window.showInformationMessage('No test was generated for this call.');
            return;
        }
        await runTests.runTestsOfShownRun(test.runPath, [test.testId]);
    };

    /**
     * Makes the run of `node` the active run: its calls in the Trace panel, then its tests in the Testing view. Rows
     * that aren't readable runs are ignored.
     */
    const openTrace = async (node: RunsTreeNode | undefined) => {
        const recording = recordCommand.inProgress;
        // Its folder is being emptied and written again
        if (node?.kind === 'run' && recording && isSamePath(node.path, recording.runDir)) {
            void vscode.window.showInformationMessage(
                `${recording.configurationName} is being recorded again. It opens when the recording finishes.`,
            );
            return;
        }
        if (node && isOpenableRun(node)) {
            const trace = await tracePanel.openRun(node);
            if (trace) {
                await runTests.showTestsOfRun(node, trace);
            }
        }
    };

    const record = new RecordCommand(recordCommand, runTestsCommand, {
        closeRun: (runDir) => {
            tracePanel.closeIfShowingRun(runDir);
            runTests.stopShowingTestsOfRun(runDir);
        },
        refreshRuns: () => runs.refresh(),
        openRun: openTrace,
    });

    context.subscriptions.push(
        runsView,
        targetsView,
        targets,
        tracePanel,
        timeline,
        runTests,
        runTestsCommand,
        recordCommand,
        backendOutput,
        runTests.onDidChangeTestStates((testStates) => timeline.showTestStates(testStates)),
        runTestsCommand.onDidChangeRunning(() => timeline.showTestsAgain()),
        recordCommand.onDidChangeRecording(() => {
            targets.showRecording(recordCommand.inProgress?.configurationName);
            timeline.showTestsAgain();
        }),
        tracePanel.onDidRequestRunTestOfCall((callIndex) => void runTestOfCall(callIndex)),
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
        vscode.commands.registerCommand('autoDebugger.runTestOfSelectedCall', () =>
            runTestOfCall(timeline.selectedCallIndex),
        ),
        vscode.commands.registerCommand('autoDebugger.addRecordingTarget', () =>
            addRecordingTarget.addTargetAtCursor(),
        ),
        vscode.commands.registerCommand('autoDebugger.goToTarget', (row: TargetRow) =>
            targetsViewCommands.goToTarget(row),
        ),
        vscode.commands.registerCommand('autoDebugger.changeCapturedValues', (row: TargetRow) =>
            targetsViewCommands.changeCapturedValues(row),
        ),
        vscode.commands.registerCommand('autoDebugger.removeTarget', (row: TargetRow) =>
            targetsViewCommands.removeTarget(row),
        ),
        vscode.commands.registerCommand(
            'autoDebugger.openConfiguration',
            (row?: ConfigurationRow) => targetsViewCommands.openConfiguration(row),
        ),
        vscode.commands.registerCommand('autoDebugger.record', (row?: ConfigurationRow) =>
            record.record(row),
        ),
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
            if (e.affectsConfiguration(backendsSetting)) {
                timeline.showTestsAgain();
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
