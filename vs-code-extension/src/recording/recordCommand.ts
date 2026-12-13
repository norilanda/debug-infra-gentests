import { join } from 'node:path';
import * as vscode from 'vscode';
import { showErrorWithAction, showErrorWithConfigureAction } from '../backend/backendMessages';
import type { RecordCommandRunner } from '../backend/recordCommandRunner';
import type { RunTestsCommandRunner } from '../backend/runTestsCommandRunner';
import { recordingConfigurationRelativePath } from '../model/constants';
import type {
    RecordingConfiguration,
    RecordingConfigurationFile,
} from '../model/recordingConfiguration';
import { loadRun, type OpenableRunNode } from '../runs/discovery';
import { configuredBackendCommand, configuredOutputRoot } from '../settings';
import { targetsViewFolderPath } from '../views/targetsTree';
import {
    readConfigurationOrShowError,
    saveConfigurationIfChanged,
} from './recordingConfigurationEditor';
import { targetCountText } from './recordingTargetPickers';
import { buildRecordRequest, recordRunDirectory } from './recordRequest';
import type { ConfigurationRow } from './targetsViewRows';

/** What the command changes outside the recording: the views that show runs. */
export interface RecordCommandViews {
    /** Closes the run in `runDir` in the Trace panel and the Testing view, so they don't show its files half-deleted. */
    closeRun(runDir: string): void;
    refreshRuns(): void;
    openRun(run: OpenableRunNode): Promise<void>;
}

/**
 * **Record**: records a configuration of `.vscode/auto-debugger.json` in the first workspace folder into
 * `<outputRoot>/<configuration name>`, replacing the previous run there, and opens the new run.
 */
export class RecordCommand {
    constructor(
        private readonly recordCommand: RecordCommandRunner,
        private readonly runTestsCommand: RunTestsCommandRunner,
        private readonly views: RecordCommandViews,
    ) {}

    /** Records `row`'s configuration; without `row`, e.g. from the command palette, asks which one if there are several. */
    async record(row?: ConfigurationRow): Promise<void> {
        const workspaceFolderPath = targetsViewFolderPath();
        if (!workspaceFolderPath) {
            void vscode.window.showInformationMessage(
                `Open a folder first: the recording configuration is ${recordingConfigurationRelativePath} in it.`,
            );
            return;
        }
        const outputRoot = configuredOutputRoot();
        if (!outputRoot) {
            void showErrorWithAction(
                'Set the output root first: the new run goes into a folder in it.',
                'Set Output Root',
                () => vscode.commands.executeCommand('autoDebugger.setOutputRoot'),
            );
            return;
        }

        const configurationPath = join(workspaceFolderPath, recordingConfigurationRelativePath);
        // The request is built from the file on disk
        if (!(await saveConfigurationIfChanged(configurationPath, 'nothing can be recorded'))) {
            return;
        }
        const file = await readConfigurationOrShowError(configurationPath);
        if (!file) {
            return;
        }
        const configuration = row
            ? findConfigurationOfRow(file, row)
            : await pickConfigurationToRecord(file);
        if (!configuration) {
            return;
        }
        const { name, language } = configuration;
        if (configuration.targets.length === 0) {
            void vscode.window.showInformationMessage(
                `The recording configuration "${name}" has no targets. Put the cursor in a method and run Add as Recording Target.`,
            );
            return;
        }
        const command = configuredBackendCommand(language);
        if (!command) {
            void showErrorWithConfigureAction(
                language,
                `No backend is set for ${language} in the Auto Debugger: Backends setting, so ${name} can't be recorded.`,
            );
            return;
        }

        const runDir = recordRunDirectory(outputRoot, name);
        if (this.runTestsCommand.isRunningTestsOf(runDir)) {
            void vscode.window.showWarningMessage(
                `Tests of ${name} are running. Wait until they finish, then record it again.`,
            );
            return;
        }
        if (!this.recordCommand.reserveFor({ configurationName: name, runDir })) {
            return;
        }
        let runWritten: boolean;
        try {
            this.views.closeRun(runDir);
            runWritten = await this.recordCommand.record({
                command,
                request: buildRecordRequest(configuration, workspaceFolderPath),
                runDir,
                cwd: workspaceFolderPath,
            });
        } finally {
            this.recordCommand.release();
        }

        this.views.refreshRuns();
        if (runWritten) {
            const run = await loadRun(runDir);
            if (run.load.ok) {
                await this.views.openRun(run as OpenableRunNode);
            }
        }
    }
}

/** The row's configuration as the file holds it now; `undefined` after telling the user it is no longer there. */
function findConfigurationOfRow(
    file: RecordingConfigurationFile,
    row: ConfigurationRow,
): RecordingConfiguration | undefined {
    const configuration = file.configurations.find((c) => c.name === row.configuration.name);
    if (!configuration) {
        void vscode.window.showWarningMessage(
            `The recording configuration "${row.configuration.name}" is no longer in ${recordingConfigurationRelativePath}.`,
        );
    }
    return configuration;
}

/** The only configuration, or the one the user picks; `undefined` when there is none or the user cancelled. */
async function pickConfigurationToRecord(
    file: RecordingConfigurationFile,
): Promise<RecordingConfiguration | undefined> {
    const configurations = file.configurations;
    if (configurations.length === 0) {
        void vscode.window.showInformationMessage(
            'There is nothing to record yet. Put the cursor in a method and run Add as Recording Target.',
        );
        return undefined;
    }
    if (configurations.length === 1) {
        return configurations[0];
    }
    const picked = await vscode.window.showQuickPick(
        configurations.map((configuration) => ({
            label: configuration.name,
            description: `${configuration.language} · ${targetCountText(configuration.targets.length)}`,
            configuration,
        })),
        { title: 'Record', placeHolder: 'Choose the recording configuration to record' },
    );
    return picked?.configuration;
}
