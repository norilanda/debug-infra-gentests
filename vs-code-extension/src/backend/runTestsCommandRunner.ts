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

/**
 * Runs tests of a run through the `run-tests` command of the backend that `autoDebugger.backends` gives for the run's
 * language. Its output goes to the Auto Debugger output channel. One `run-tests` at a time.
 */
export class RunTestsCommandRunner implements vscode.Disposable {
    private readonly output = vscode.window.createOutputChannel('Auto Debugger');

    private running = false;

    /** Whether tests of `run` can be run now; if not, tells the user why. */
    checkCanRunTestsOf(run: OpenableRunNode): boolean {
        return this.backendCommandToRunTestsOf(run) !== undefined;
    }

    /**
     * Runs the tests `testIds` of `run`, or all its tests if `testIds` is empty, and tells the user when it fails.
     * `undefined` when it didn't start the backend: another `run-tests` is running or no backend is configured.
     */
    async runTests(
        run: OpenableRunNode,
        testIds: readonly string[],
        token?: vscode.CancellationToken,
    ): Promise<BackendProcessEnd | undefined> {
        const command = this.backendCommandToRunTestsOf(run);
        if (!command) {
            return undefined;
        }

        this.running = true;
        void setContextKey(contextKeys.runTestsInProgress, true);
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
            this.running = false;
            void setContextKey(contextKeys.runTestsInProgress, false);
        }
    }

    /** `undefined`, after telling the user why, when another `run-tests` is running or no backend is set. */
    private backendCommandToRunTestsOf(run: OpenableRunNode): string | undefined {
        if (this.running) {
            void vscode.window.showWarningMessage(
                'Tests are already running. Wait until they finish.',
            );
            return undefined;
        }
        const language = run.load.run.language;
        const command = configuredBackendCommand(language);
        if (!command) {
            void showErrorWithConfigureAction(
                language,
                `No backend is set for ${language} runs in the Auto Debugger: Backends setting, so tests can't be run.`,
            );
        }
        return command;
    }

    dispose(): void {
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
