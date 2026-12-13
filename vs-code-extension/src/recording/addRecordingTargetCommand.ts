import { join } from 'node:path';
import * as vscode from 'vscode';
import { showErrorWithConfigureAction } from '../backend/backendMessages';
import type { DescribeTargetCommandRunner } from '../backend/describeTargetCommandRunner';
import { recordingConfigurationRelativePath } from '../model/constants';
import { configuredBackendCommand } from '../settings';
import {
    describeTargetOrShowMessage,
    pickCaptureAndStoreTarget,
    type TargetLookup,
} from './describeAndStoreTarget';
import {
    readConfigurationOrShowError,
    saveConfigurationIfChanged,
    showInformationWithOpenConfiguration,
} from './recordingConfigurationEditor';
import { findTarget } from './recordingConfigurationFile';
import { pickConfiguration } from './recordingTargetPickers';

/**
 * **Add as Recording Target**: asks the backend's `describe-target` which method is at the cursor, lets the user pick
 * the values to capture and stores the target in `.vscode/auto-debugger.json` of the file's workspace folder.
 */
export class AddRecordingTargetCommand {
    constructor(private readonly describeTargetCommand: DescribeTargetCommandRunner) {}

    async addTargetAtCursor(): Promise<void> {
        const editor = vscode.window.activeTextEditor;
        if (editor?.document.uri.scheme !== 'file') {
            void vscode.window.showInformationMessage(
                'Open a source file and put the cursor inside the method to record.',
            );
            return;
        }
        const document = editor.document;
        const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
        if (!workspaceFolder) {
            void vscode.window.showInformationMessage(
                'The file is not in an open workspace folder. Open the project folder, so the target can be stored in its .vscode/auto-debugger.json.',
            );
            return;
        }
        const language = document.languageId;
        const command = configuredBackendCommand(language);
        if (!command) {
            void showErrorWithConfigureAction(
                language,
                `No backend is set for ${language} files in the Auto Debugger: Backends setting, so the method at the cursor can't be looked up.`,
            );
            return;
        }

        const workspaceFolderPath = workspaceFolder.uri.fsPath;
        const configurationPath = join(workspaceFolderPath, recordingConfigurationRelativePath);
        if (!(await saveConfigurationIfChanged(configurationPath))) {
            return;
        }
        const configurationFile = await readConfigurationOrShowError(configurationPath);
        if (!configurationFile) {
            return;
        }
        const configurationChoice = await pickConfiguration(
            configurationFile,
            language,
            workspaceFolder.name,
        );
        if (!configurationChoice) {
            return;
        }
        // A new configuration isn't in the file yet, so the backend reads the options it copies from the configuration
        // it copies them from, or gets none and uses its defaults
        const configuration =
            configurationChoice.kind === 'existing' ? configurationChoice.configuration : undefined;
        const optionsFrom =
            configurationChoice.kind === 'existing'
                ? configurationChoice.configuration
                : configurationChoice.optionsFrom;
        const configurationName =
            configurationChoice.kind === 'existing'
                ? configurationChoice.configuration.name
                : configurationChoice.name;
        const newConfigurationBackendPart =
            configurationChoice.kind === 'new' ? optionsFrom?.[language] : undefined;

        // The backend reads the file from disk
        if (document.isDirty && !(await document.save())) {
            void vscode.window.showErrorMessage(
                `${document.fileName} could not be saved, so the method at the cursor can't be looked up.`,
            );
            return;
        }
        const lookup: TargetLookup = {
            command,
            language,
            sourceFile: document.uri.fsPath,
            line: editor.selection.active.line + 1,
            workspaceFolderPath,
            configurationPath,
            configurationName,
            optionsConfigurationName: optionsFrom?.name,
            newConfigurationBackendPart,
        };
        const target = await describeTargetOrShowMessage(this.describeTargetCommand, lookup);
        if (!target) {
            return;
        }
        const storedTarget = findTarget(configuration, target.signature);
        // So the user needn't write how to start the program before the first recording. The backend proposes only the
        // keys the configuration's part lacks, e.g. a jar built since the first target was added.
        const suggestedBackendPart =
            newConfigurationBackendPart !== undefined ? undefined : target.suggestedOptions;
        const saved = await pickCaptureAndStoreTarget(target, storedTarget?.capture, lookup, {
            name: configurationName,
            language,
            isNew: configurationChoice.kind === 'new',
            backendPart: newConfigurationBackendPart ?? suggestedBackendPart,
        });
        if (saved) {
            const optionsText =
                newConfigurationBackendPart !== undefined
                    ? ` Its "${language}" options were copied from "${optionsFrom?.name}".`
                    : suggestedOptionsText(
                          language,
                          suggestedBackendPart,
                          target.suggestedOptionsNotes,
                      );
            const message = storedTarget
                ? `Updated the values captured for ${target.displayName} in the recording configuration "${configurationName}".${optionsText}`
                : `Added ${target.displayName} to the recording configuration "${configurationName}".${optionsText}`;
            void showInformationWithOpenConfiguration(
                workspaceFolder.index !== 0
                    ? `${message} It is in the folder ${workspaceFolder.name}; the Targets view shows only the first workspace folder's configurations.`
                    : message,
                configurationPath,
            );
        }
    }
}

/**
 * What the backend filled in, e.g. ` Filled in its "java" options: {"source":"src"}. No jar … contains …`, with the
 * notes on what it couldn't; empty when it proposed nothing.
 */
function suggestedOptionsText(
    language: string,
    suggestedOptions: Record<string, unknown> | undefined,
    notes: readonly string[] | undefined,
): string {
    if (suggestedOptions === undefined) {
        return '';
    }
    const filledIn =
        Object.keys(suggestedOptions).length > 0
            ? [` Filled in its "${language}" options: ${JSON.stringify(suggestedOptions)}.`]
            : [];
    return [...filledIn, ...(notes ?? []).map((note) => ` ${note.replace(/\.$/, '')}.`)].join('');
}
