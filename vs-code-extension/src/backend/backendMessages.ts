import * as vscode from 'vscode';
import { openBackendsSetting } from '../settings';
import type { BackendProcessEnd } from './backendProcess';

/** An error message with a **Configure Backend for <language>** button that opens the backends setting. */
export function showErrorWithConfigureAction(language: string, message: string): Promise<void> {
    return showErrorWithAction(message, `Configure Backend for ${language}`, openBackendsSetting);
}

export function showErrorWithOutputAction(
    output: vscode.OutputChannel,
    message: string,
): Promise<void> {
    return showErrorWithAction(message, 'Show Output', () => output.show());
}

export async function showErrorWithAction(
    message: string,
    actionLabel: string,
    action: () => unknown,
): Promise<void> {
    if ((await vscode.window.showErrorMessage(message, actionLabel)) === actionLabel) {
        await action();
    }
}

export interface BackendCommandReportContext {
    output: vscode.OutputChannel;
    /** The backend command's name in the log, e.g. `run-tests`. */
    commandName: string;
    /** The configured command that was started. */
    command: string;
    language: string;
    /** What couldn't be done, completing "…: the backend was stopped by SIGKILL", e.g. `Tests of calc could not be run`. */
    failure: string;
}

/**
 * Logs an end without an exit code (cancelled, stopped by a signal, not started) and tells the user, except when
 * cancelled. Returns whether `end` was one of these, so the caller handles only the exit code.
 */
export function reportEndWithoutExitCode(
    end: BackendProcessEnd,
    { output, commandName, command, language, failure }: BackendCommandReportContext,
): end is Exclude<BackendProcessEnd, { kind: 'exited' }> {
    switch (end.kind) {
        case 'exited':
            return false;
        case 'cancelled':
            output.appendLine(`${commandName} was cancelled.\n`);
            return true;
        case 'killed':
            output.appendLine(`${commandName} was stopped by ${end.signal}.\n`);
            void showErrorWithOutputAction(
                output,
                `${failure}: the backend was stopped by ${end.signal}.`,
            );
            return true;
        case 'failedToStart':
            output.appendLine(`The backend could not be started: ${end.message}\n`);
            void showErrorWithConfigureAction(
                language,
                `The ${language} backend ${command} could not be started: ${end.message}`,
            );
            return true;
    }
}
