/** Changes to `.vscode/auto-debugger.json` from the UI, with the messages that tell the user what went wrong. */

import * as vscode from 'vscode';
import { showErrorWithAction } from '../backend/backendMessages';
import { recordingConfigurationRelativePath } from '../model/constants';
import type { RecordingConfigurationFile, RecordingTarget } from '../model/recordingConfiguration';
import {
    addOrReplaceTarget,
    type ChosenConfiguration,
    configurationNameOffset,
    readRecordingConfigurationFile,
    removeTarget,
    withConfiguration,
    writeRecordingConfigurationFile,
} from './recordingConfigurationFile';

const openConfigurationAction = 'Open Configuration';

/**
 * Saves the file if it is open with unsaved changes, since the backend reads it from disk. Returns whether it is saved
 * now; if not, the user was told why: `consequence` completes "could not be saved, so …".
 */
export async function saveConfigurationIfChanged(
    path: string,
    consequence = "the method can't be looked up",
): Promise<boolean> {
    const document = openDocumentWithUnsavedChanges(path);
    if (document && !(await document.save())) {
        void vscode.window.showErrorMessage(
            `${recordingConfigurationRelativePath} could not be saved, so ${consequence}.`,
        );
        return false;
    }
    return true;
}

/** The file's content, or `undefined` after telling the user why it can't be used. */
export async function readConfigurationOrShowError(
    path: string,
): Promise<RecordingConfigurationFile | undefined> {
    const load = await readRecordingConfigurationFile(path);
    if (!load.ok) {
        void showErrorWithAction(
            `${recordingConfigurationRelativePath} can't be used: ${load.reason}`,
            openConfigurationAction,
            () => openConfigurationFile(path),
        );
        return undefined;
    }
    return load.file;
}

/**
 * Reads the file again, since it may have changed while the user was choosing, adds the target and writes it. Returns
 * whether it was written; if not, the user was told why.
 */
export async function addOrReplaceTargetInFile(
    path: string,
    chosen: ChosenConfiguration,
    target: RecordingTarget,
): Promise<boolean> {
    if (openDocumentWithUnsavedChanges(path)) {
        void vscode.window.showWarningMessage(
            `Save ${recordingConfigurationRelativePath} first, so the changes made in it aren't lost, then add the target again.`,
        );
        return false;
    }
    const file = await readConfigurationOrShowError(path);
    if (!file) {
        return false;
    }
    const updated = addOrReplaceTarget(file, chosen, target);
    if (!updated.ok) {
        void vscode.window.showWarningMessage(
            `The target was not added, because ${updated.reason} while the values were being chosen. Add it again.`,
        );
        return false;
    }
    return writeConfigurationOrShowError(path, updated.file);
}

/** Reads the file again, removes the target and writes it. Returns whether it was written; if not, the user was told why. */
export async function removeTargetFromFile(
    path: string,
    configurationName: string,
    signature: string,
): Promise<boolean> {
    if (openDocumentWithUnsavedChanges(path)) {
        void vscode.window.showWarningMessage(
            `Save ${recordingConfigurationRelativePath} first, so the changes made in it aren't lost, then remove the target again.`,
        );
        return false;
    }
    const file = await readConfigurationOrShowError(path);
    if (!file) {
        return false;
    }
    const updated = removeTarget(file, configurationName, signature);
    if (!updated) {
        void vscode.window.showWarningMessage(
            `The target is no longer in the recording configuration "${configurationName}".`,
        );
        return false;
    }
    return writeConfigurationOrShowError(path, updated);
}

/** Returns whether it was written; if not, the user was told why. */
export async function writeConfigurationOrShowError(
    path: string,
    file: RecordingConfigurationFile,
): Promise<boolean> {
    try {
        await writeRecordingConfigurationFile(path, file);
        return true;
    } catch (e) {
        void vscode.window.showErrorMessage(
            `${recordingConfigurationRelativePath} could not be written: ${(e as Error).message}`,
        );
        return false;
    }
}

function openDocumentWithUnsavedChanges(path: string): vscode.TextDocument | undefined {
    return vscode.workspace.textDocuments.find(
        (document) => document.isDirty && document.uri.fsPath === vscode.Uri.file(path).fsPath,
    );
}

/**
 * An information message with an **Open Configuration** button. If the file or the configuration `newConfiguration`
 * isn't there yet, the button first adds it empty, so there is a place for the backend's options; with `backendPart`,
 * the options it copied.
 */
export async function showInformationWithOpenConfiguration(
    message: string,
    path: string,
    newConfiguration?: { configurationName: string; language: string; backendPart?: unknown },
): Promise<void> {
    if (
        (await vscode.window.showInformationMessage(message, openConfigurationAction)) !==
        openConfigurationAction
    ) {
        return;
    }
    // An unreadable file or one with unsaved changes is only opened, so nothing in it is lost
    if (newConfiguration && !openDocumentWithUnsavedChanges(path)) {
        const load = await readRecordingConfigurationFile(path);
        if (load.ok) {
            const file = withConfiguration(
                load.file,
                newConfiguration.configurationName,
                newConfiguration.language,
                newConfiguration.backendPart,
            );
            const needsWrite = file !== load.file || !load.exists;
            // A file that couldn't be created can't be opened either
            if (needsWrite && !(await writeConfigurationOrShowError(path, file)) && !load.exists) {
                return;
            }
        }
    }
    await openConfigurationFile(path);
}

/** Opens the file, at the configuration `configurationName` if it is given and found. */
export async function openConfigurationFile(
    path: string,
    configurationName?: string,
): Promise<void> {
    try {
        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path));
        const offset =
            configurationName === undefined
                ? undefined
                : configurationNameOffset(document.getText(), configurationName);
        const position = offset === undefined ? undefined : document.positionAt(offset);
        await vscode.window.showTextDocument(document, {
            selection: position && new vscode.Range(position, position),
        });
    } catch (e) {
        void vscode.window.showErrorMessage(
            `${recordingConfigurationRelativePath} could not be opened: ${(e as Error).message}`,
        );
    }
}
