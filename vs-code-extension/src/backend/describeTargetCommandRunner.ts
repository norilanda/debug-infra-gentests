import * as vscode from 'vscode';
import type { DescribeTargetError, TargetDescription } from '../model/targetDescription';
import { parseAndValidateDescribeTargetOutput } from '../recording/describeTargetOutput';
import { reportEndWithoutExitCode, showErrorWithOutputAction } from './backendMessages';
import {
    commandLineForDisplay,
    describeTargetArguments,
    runBackendProcess,
} from './backendProcess';

export interface DescribeTargetRequest {
    command: string;
    language: string;
    file: string;
    /** Counted from 1. */
    line: number;
    /** Where the backend reads its options from; none for a configuration that isn't in the file yet. */
    configuration?: { configFile: string; name: string };
    /** The backend runs in it and proposes the options of a configuration that has none relative to it. */
    workspaceFolder: string;
}

/** The backend's answer: the target, or its error document, whose message the caller shows. */
export type DescribeTargetAnswer =
    | { kind: 'description'; description: TargetDescription }
    | { kind: 'error'; error: DescribeTargetError };

/**
 * Runs the backend's `describe-target` command with a cancellable progress notification. Its stderr goes to the Auto
 * Debugger output channel; its stdout is the answer.
 */
export class DescribeTargetCommandRunner {
    constructor(private readonly output: vscode.OutputChannel) {}

    /** The backend's answer, or `undefined` when cancelled or when the backend failed; the user was told why then. */
    async describeTarget(
        request: DescribeTargetRequest,
    ): Promise<DescribeTargetAnswer | undefined> {
        const { command, line } = request;
        const args = describeTargetArguments(
            request.file,
            line,
            request.workspaceFolder,
            request.configuration,
        );
        this.output.appendLine(`> ${commandLineForDisplay(command, args)}`);
        let stdout = '';
        const end = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `Finding the method at line ${line}…`,
                cancellable: true,
            },
            (_progress, token) => {
                const abort = new AbortController();
                const cancelSubscription = token.onCancellationRequested(() => abort.abort());
                return runBackendProcess(command, args, {
                    cwd: request.workspaceFolder,
                    onOutput: (text, stream) => {
                        if (stream === 'stdout') {
                            stdout += text;
                        } else {
                            this.output.append(text);
                        }
                    },
                    signal: abort.signal,
                }).finally(() => cancelSubscription.dispose());
            },
        );

        const failure = `The method at line ${line} could not be looked up`;
        const context = {
            output: this.output,
            commandName: 'describe-target',
            command,
            language: request.language,
            failure,
        };
        if (reportEndWithoutExitCode(end, context)) {
            return undefined;
        }

        const outcome = parseAndValidateDescribeTargetOutput(stdout, end.exitCode);
        switch (outcome.kind) {
            case 'backendFailure':
                this.output.appendLine(`describe-target ended with exit code ${end.exitCode}.`);
                if (stdout.trim()) {
                    this.output.appendLine(`Its output:\n${stdout.trimEnd()}`);
                }
                this.output.appendLine(`${outcome.reason}\n`);
                void showErrorWithOutputAction(this.output, `${failure}: ${outcome.reason}.`);
                return undefined;
            case 'error':
                this.output.appendLine(`describe-target: ${outcome.error.message}\n`);
                return outcome;
            case 'description':
                this.output.appendLine(`describe-target found ${outcome.description.signature}.\n`);
                return outcome;
        }
    }
}
