import { join, relative, sep } from 'node:path';
import * as vscode from 'vscode';
import { showErrorWithConfigureAction } from '../backend/backendMessages';
import type { DescribeTargetCommandRunner } from '../backend/describeTargetCommandRunner';
import { recordingConfigurationRelativePath } from '../model/constants';
import { configuredBackendCommand } from '../settings';
import {
    addOrReplaceTargetInFile,
    readConfigurationOrShowError,
    saveConfigurationIfChanged,
    showInformationWithOpenConfiguration,
} from './recordingConfigurationEditor';
import { findTarget } from './recordingConfigurationFile';
import { pickCapture, pickConfiguration } from './recordingTargetPickers';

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
        // A new configuration isn't in the file yet, so the backend gets none and uses its defaults
        const configuration =
            configurationChoice.kind === 'existing' ? configurationChoice.configuration : undefined;
        const configurationName =
            configurationChoice.kind === 'existing'
                ? configurationChoice.configuration.name
                : configurationChoice.name;

        // The backend reads the file from disk
        if (document.isDirty && !(await document.save())) {
            void vscode.window.showErrorMessage(
                `${document.fileName} could not be saved, so the method at the cursor can't be looked up.`,
            );
            return;
        }
        const answer = await this.describeTargetCommand.describeTarget({
            command,
            language,
            file: document.uri.fsPath,
            line: editor.selection.active.line + 1,
            configuration: configuration && {
                configFile: configurationPath,
                name: configuration.name,
            },
            cwd: workspaceFolderPath,
        });
        if (!answer) {
            return;
        }
        if (answer.kind === 'error') {
            // The fix is in the backend's part of the configuration, e.g. the source folders or the classpath
            if (answer.error.kind === 'unresolved') {
                void showInformationWithOpenConfiguration(answer.error.message, configurationPath, {
                    configurationName,
                    language,
                });
            } else {
                void vscode.window.showInformationMessage(answer.error.message);
            }
            return;
        }

        const target = answer.description;
        const storedTarget = findTarget(configuration, target.signature);
        const capture = await pickCapture(target, storedTarget?.capture);
        if (!capture) {
            return;
        }
        const saved = await addOrReplaceTargetInFile(
            configurationPath,
            { name: configurationName, language, isNew: configurationChoice.kind === 'new' },
            {
                signature: target.signature,
                displayName: target.displayName,
                file: relative(workspaceFolderPath, document.uri.fsPath).split(sep).join('/'),
                capture,
            },
        );
        if (saved) {
            const message = storedTarget
                ? `Updated the values captured for ${target.displayName} in the recording configuration "${configurationName}".`
                : `Added ${target.displayName} to the recording configuration "${configurationName}".`;
            void showInformationWithOpenConfiguration(message, configurationPath);
        }
    }
}
