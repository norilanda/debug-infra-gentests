import * as vscode from 'vscode';
import type { OpenableRunNode } from '../runs/discovery';
import { configuredBackendCommand, openBackendsSetting } from '../settings';
import { contextKeys, setContextKey } from '../views/contextKeys';
import {
    commandLineForDisplay,
    runBackendProcess,
    runTestsArguments,
    type BackendProcessEnd,
} from './backendProcess';

/** Why tests can't be run now: another `run-tests` is running, or no backend is set for the run's language. */
export interface CannotRunTests {
    kind: 'testsRunning' | 'noBackend';
    message: string;
}

/**
 * Runs tests of a run through the `run-tests` command of the backend that `autoDebugger.backends` gives for the run's
 * language. Its output goes to the Auto Debugger output channel. One `run-tests` at a time: a caller reserves the
 * runner, runs the tests and releases it.
 */
export class RunTestsCommandRunner implements vscode.Disposable {
    private readonly output = vscode.window.createOutputChannel('Auto Debugger');

    private running = false;

    private readonly runningEmitter = new vscode.EventEmitter<void>();

    /** Fires when the runner is reserved or released. */
    readonly onDidChangeRunning = this.runningEmitter.event;

    /** Why tests of runs in `language` can't be run now; `undefined` when they can. */
    cannotRunTestsReason(language: string): CannotRunTests | undefined {
        if (this.running) {
            return {
                kind: 'testsRunning',
                message: 'Tests are already running. Wait until they finish.',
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
        this.setRunning(true);
        return true;
    }

    release(): void {
        this.setRunning(false);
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

    private setRunning(running: boolean): void {
        this.running = running;
        void setContextKey(contextKeys.runTestsInProgress, running);
        this.runningEmitter.fire();
    }

    /** `undefined`, after telling the user why, when another `run-tests` is running or no backend is set. */
    private backendCommandToRunTestsOf(run: OpenableRunNode): string | undefined {
        const language = run.load.run.language;
        const cannotRun = this.cannotRunTestsReason(language);
        switch (cannotRun?.kind) {
            case 'testsRunning':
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
        this.output.dispose();
    }

    private report(run: OpenableRunNode, command: string, end: BackendProcessEnd): void {
        switch (end.kind) {
            case 'exited':
                this.output.appendLine(`run-tests ended with exit code ${end.exitCode}.\n`);
                if (end.exitCode !== 0) {
                    void this.showErrorWithOutputAction(
                        `Tests of ${run.name} could not be run (exit code ${end.exitCode}).`,
                    );
                }
                return;
            case 'killed':
                this.output.appendLine(`run-tests was stopped by ${end.signal}.\n`);
                void this.showErrorWithOutputAction(
                    `Tests of ${run.name} could not be run: the backend was stopped by ${end.signal}.`,
                );
                return;
            case 'cancelled':
                this.output.appendLine('run-tests was cancelled.\n');
                return;
            case 'failedToStart': {
                this.output.appendLine(`The backend could not be started: ${end.message}\n`);
                const language = run.load.run.language;
                void showErrorWithConfigureAction(
                    language,
                    `The ${language} backend ${command} could not be started: ${end.message}`,
                );
                return;
            }
        }
    }

    private showErrorWithOutputAction(message: string): Promise<void> {
        return showErrorWithAction(message, 'Show Output', () => this.output.show());
    }
}

function showErrorWithConfigureAction(language: string, message: string): Promise<void> {
    return showErrorWithAction(message, `Configure Backend for ${language}`, openBackendsSetting);
}

async function showErrorWithAction(
    message: string,
    actionLabel: string,
    action: () => unknown,
): Promise<void> {
    if ((await vscode.window.showErrorMessage(message, actionLabel)) === actionLabel) {
        await action();
    }
}
