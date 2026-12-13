import * as vscode from 'vscode';
import { isSamePath, type OpenableRunNode } from '../runs/discovery';
import { configuredBackendCommand } from '../settings';
import { contextKeys, setContextKey } from '../views/contextKeys';
import {
    reportEndWithoutExitCode,
    showErrorWithConfigureAction,
    showErrorWithOutputAction,
} from './backendMessages';
import {
    commandLineForDisplay,
    runBackendProcess,
    runTestsArguments,
    type BackendProcessEnd,
} from './backendProcess';
import type { RecordCommandRunner } from './recordCommandRunner';

/**
 * Why tests can't be run now: another `run-tests` is running, the run is being recorded again, or no backend is set for
 * the run's language.
 */
export interface CannotRunTests {
    kind: 'testsRunning' | 'runBeingRecorded' | 'noBackend';
    message: string;
}

/**
 * Runs tests of a run through the `run-tests` command of the backend that `autoDebugger.backends` gives for the run's
 * language. Its output goes to the Auto Debugger output channel. One `run-tests` at a time: a caller reserves the
 * runner, runs the tests and releases it.
 */
export class RunTestsCommandRunner implements vscode.Disposable {
    /** The run whose tests are running. */
    private runningTestsRunPath: string | undefined;

    private readonly runningEmitter = new vscode.EventEmitter<void>();

    /** Fires when the runner is reserved or released. */
    readonly onDidChangeRunning = this.runningEmitter.event;

    constructor(
        private readonly output: vscode.OutputChannel,
        private readonly recordCommand: RecordCommandRunner,
    ) {}

    /** Why tests of the run in `runPath`, of `language`, can't be run now; `undefined` when they can. */
    cannotRunTestsReason(language: string, runPath: string): CannotRunTests | undefined {
        if (this.runningTestsRunPath !== undefined) {
            return {
                kind: 'testsRunning',
                message: 'Tests are already running. Wait until they finish.',
            };
        }
        const recording = this.recordCommand.inProgress;
        if (recording && isSamePath(recording.runDir, runPath)) {
            return {
                kind: 'runBeingRecorded',
                message: `${recording.configurationName} is being recorded again, so the tests of this run can't be run. Wait until the recording finishes.`,
            };
        }
        if (!configuredBackendCommand(language)) {
            return {
                kind: 'noBackend',
                message: `No backend is set for ${language} runs in the Auto Debugger: Backends setting, so tests can't be run.`,
            };
        }
        return undefined;
    }

    /**
     * Reserves the runner for tests of `run` if they can be run now, so no other run starts while the caller prepares
     * this one; if not, tells the user why. Returns whether it was reserved; then the caller must call `release`.
     */
    reserveFor(run: OpenableRunNode): boolean {
        if (this.backendCommandToRunTestsOf(run) === undefined) {
            return false;
        }
        this.setRunningTestsRunPath(run.path);
        return true;
    }

    release(): void {
        this.setRunningTestsRunPath(undefined);
    }

    isRunningTestsOf(runPath: string): boolean {
        return (
            this.runningTestsRunPath !== undefined && isSamePath(this.runningTestsRunPath, runPath)
        );
    }

    /**
     * Runs the tests `testIds` of `run`, or all its tests if `testIds` is empty, and tells the user when it fails. Call
     * it between `reserveFor` and `release`. `undefined` when it didn't start the backend: the backend setting was
     * removed since.
     */
    async runTests(
        run: OpenableRunNode,
        testIds: readonly string[],
        token?: vscode.CancellationToken,
    ): Promise<BackendProcessEnd | undefined> {
        const command = configuredBackendCommand(run.load.run.language);
        if (!command) {
            return undefined;
        }

        const abort = new AbortController();
        const cancelSubscription = token?.onCancellationRequested(() => abort.abort());
        try {
            const args = runTestsArguments(run.path, testIds);
            this.output.appendLine(`> ${commandLineForDisplay(command, args)}`);
            const end = await runBackendProcess(command, args, {
                cwd: run.path,
                onOutput: (text) => this.output.append(text),
                signal: abort.signal,
            });
            this.report(run, command, end);
            return end;
        } finally {
            cancelSubscription?.dispose();
        }
    }

    private setRunningTestsRunPath(runPath: string | undefined): void {
        this.runningTestsRunPath = runPath;
        void setContextKey(contextKeys.runTestsInProgress, runPath !== undefined);
        this.runningEmitter.fire();
    }

    /** `undefined`, after telling the user why, when another `run-tests` is running, the run is being recorded or no backend is set. */
    private backendCommandToRunTestsOf(run: OpenableRunNode): string | undefined {
        const language = run.load.run.language;
        const cannotRun = this.cannotRunTestsReason(language, run.path);
        switch (cannotRun?.kind) {
            case 'testsRunning':
            case 'runBeingRecorded':
                void vscode.window.showWarningMessage(cannotRun.message);
                return undefined;
            case 'noBackend':
                void showErrorWithConfigureAction(language, cannotRun.message);
                return undefined;
        }
        return configuredBackendCommand(language);
    }

    dispose(): void {
        this.runningEmitter.dispose();
    }

    private report(run: OpenableRunNode, command: string, end: BackendProcessEnd): void {
        const failure = `Tests of ${run.name} could not be run`;
        const context = {
            output: this.output,
            commandName: 'run-tests',
            command,
            language: run.load.run.language,
            failure,
        };
        if (reportEndWithoutExitCode(end, context)) {
            return;
        }
        this.output.appendLine(`run-tests ended with exit code ${end.exitCode}.\n`);
        if (end.exitCode !== 0) {
            void showErrorWithOutputAction(this.output, `${failure} (exit code ${end.exitCode}).`);
        }
    }
}
