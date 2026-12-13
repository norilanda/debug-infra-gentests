import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { contractFileNames } from '../model/constants';
import type { RecordRequest } from '../recording/recordRequest';
import { recordingOutcome } from '../recording/recordingOutcome';
import { fileVersion } from '../runs/activeRunLoader';
import { readRunJson } from '../runs/runJsonLoader';
import { contextKeys, setContextKey } from '../views/contextKeys';
import { reportEndWithoutExitCode, showErrorWithOutputAction } from './backendMessages';
import { commandLineForDisplay, recordArguments, runBackendProcess } from './backendProcess';

export interface RecordingInProgress {
    configurationName: string;
    runDir: string;
}

export interface RecordingStart {
    command: string;
    request: RecordRequest;
    runDir: string;
    cwd: string;
}

/** Keeps the first part of stderr only, which holds the reason when the backend refuses at once. */
const maxKeptStderrLength = 64 * 1024;

/**
 * Runs the backend's `record` command with a cancellable progress notification; its output goes to the Auto Debugger
 * output channel. One recording at a time, since the Java backend's instrumentation uses fixed ports: a caller
 * reserves the runner, records and releases it.
 */
export class RecordCommandRunner implements vscode.Disposable {
    private recording: RecordingInProgress | undefined;

    /** Stops the running `record`; also on dispose, since its own process group doesn't end with the extension. */
    private recordingAbort: AbortController | undefined;

    private readonly recordingEmitter = new vscode.EventEmitter<void>();

    /** Fires when the runner is reserved or released. */
    readonly onDidChangeRecording = this.recordingEmitter.event;

    constructor(private readonly output: vscode.OutputChannel) {}

    get inProgress(): RecordingInProgress | undefined {
        return this.recording;
    }

    /**
     * Reserves the runner for `recording` unless another recording runs; then the user is told why. Returns whether it
     * was reserved; then the caller must call `release`.
     */
    reserveFor(recording: RecordingInProgress): boolean {
        if (this.recording) {
            void vscode.window.showWarningMessage(
                `${this.recording.configurationName} is being recorded. Wait until it finishes or cancel it.`,
            );
            return false;
        }
        this.setRecording(recording);
        return true;
    }

    release(): void {
        this.setRecording(undefined);
    }

    /**
     * Records `start.request` into `start.runDir` and tells the user when it fails or is cancelled. Call it between
     * `reserveFor` and `release`. Returns whether this recording wrote a run.json, so the run can be opened.
     */
    async record(start: RecordingStart): Promise<boolean> {
        const { command, request, runDir } = start;
        const requestDir = await this.writeRequestFile(request);
        if (!requestDir) {
            return false;
        }
        const runJsonPath = join(runDir, contractFileNames.run);
        const runJsonVersionBefore = await fileVersion(runJsonPath);
        let stderr = '';
        let end;
        try {
            const args = recordArguments(join(requestDir, 'request.json'), runDir);
            this.output.appendLine(`> ${commandLineForDisplay(command, args)}`);
            end = await vscode.window.withProgress(
                {
                    location: vscode.ProgressLocation.Notification,
                    title: `Recording ${request.name}…`,
                    cancellable: true,
                },
                (_progress, token) => {
                    const abort = new AbortController();
                    this.recordingAbort = abort;
                    const cancelSubscription = token.onCancellationRequested(() => abort.abort());
                    return runBackendProcess(command, args, {
                        cwd: start.cwd,
                        onOutput: (text, stream) => {
                            this.output.append(text);
                            if (stream === 'stderr' && stderr.length < maxKeptStderrLength) {
                                stderr += text;
                            }
                        },
                        signal: abort.signal,
                        killsWholeProcessGroup: true,
                    }).finally(() => cancelSubscription.dispose());
                },
            );
        } finally {
            this.recordingAbort = undefined;
            await rm(requestDir, { recursive: true, force: true });
        }

        const failurePrefix = `Recording ${request.name} failed`;
        const context = {
            output: this.output,
            commandName: 'record',
            command,
            language: request.language,
            failure: failurePrefix,
        };
        if (reportEndWithoutExitCode(end, context)) {
            if (end.kind === 'cancelled') {
                void vscode.window.showInformationMessage('Recording cancelled.');
            }
            return false;
        }

        this.output.appendLine(`record ended with exit code ${end.exitCode}.\n`);
        const runJsonVersionAfter = await fileVersion(runJsonPath);
        const runJsonWritten =
            runJsonVersionAfter !== 'missing' && runJsonVersionAfter !== runJsonVersionBefore;
        const writtenRunJson = runJsonWritten ? await readRunJson(runJsonPath) : undefined;
        const outcome = recordingOutcome(end.exitCode, writtenRunJson, stderr);
        if (outcome.failure !== undefined) {
            void showErrorWithOutputAction(
                this.output,
                `${failurePrefix}: ${outcome.failure.replace(/\.$/, '')}.`,
            );
        }
        return outcome.kind === 'runWritten';
    }

    dispose(): void {
        this.recordingAbort?.abort();
        this.recordingEmitter.dispose();
    }

    private setRecording(recording: RecordingInProgress | undefined): void {
        this.recording = recording;
        void setContextKey(contextKeys.recordingInProgress, recording !== undefined);
        this.recordingEmitter.fire();
    }

    /** The temporary folder that holds the request as `request.json`, or `undefined` after telling the user why not. */
    private async writeRequestFile(request: RecordRequest): Promise<string | undefined> {
        try {
            const requestDir = await mkdtemp(join(tmpdir(), 'auto-debugger-record-'));
            await writeFile(
                join(requestDir, 'request.json'),
                JSON.stringify(request, null, 4) + '\n',
                'utf8',
            );
            return requestDir;
        } catch (e) {
            void vscode.window.showErrorMessage(
                `The recording request could not be written: ${(e as Error).message}`,
            );
            return undefined;
        }
    }
}
