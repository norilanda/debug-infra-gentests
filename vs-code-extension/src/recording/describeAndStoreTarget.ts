/** The steps that Add as Recording Target and Change Captured Values share: ask the backend, pick, store. */

import { relative, sep } from 'node:path';
import * as vscode from 'vscode';
import type { DescribeTargetCommandRunner } from '../backend/describeTargetCommandRunner';
import type { TargetDescription } from '../model/targetDescription';
import { captureNamesOf } from './captureChoices';
import {
    addOrReplaceTargetInFile,
    showInformationWithOpenConfiguration,
} from './recordingConfigurationEditor';
import type { ChosenConfiguration } from './recordingConfigurationFile';
import { pickCapture } from './recordingTargetPickers';

export interface TargetLookup {
    command: string;
    language: string;
    /** Absolute; saved already, since the backend reads it from disk. */
    sourceFile: string;
    /** Counted from 1. */
    line: number;
    workspaceFolderPath: string;
    configurationPath: string;
    configurationName: string;
    /**
     * The configuration in the file the backend reads its options from: `configurationName` once it is in the file,
     * the one a new configuration copies its options from, or none for the backend's defaults.
     */
    optionsConfigurationName: string | undefined;
    /** The backend part a configuration that isn't in the file yet starts with, copied from another one. */
    newConfigurationBackendPart?: unknown;
}

/** describe-target's description of the method at the line, or `undefined` after telling the user why there is none. */
export async function describeTargetOrShowMessage(
    describeTargetCommand: DescribeTargetCommandRunner,
    lookup: TargetLookup,
): Promise<TargetDescription | undefined> {
    const answer = await describeTargetCommand.describeTarget({
        command: lookup.command,
        language: lookup.language,
        file: lookup.sourceFile,
        line: lookup.line,
        configuration:
            lookup.optionsConfigurationName === undefined
                ? undefined
                : { configFile: lookup.configurationPath, name: lookup.optionsConfigurationName },
        workspaceFolder: lookup.workspaceFolderPath,
    });
    if (!answer) {
        return undefined;
    }
    if (answer.kind === 'error') {
        // The fix is in the backend's part of the configuration, e.g. the source folders or the classpath
        if (answer.error.kind === 'unresolved') {
            void showInformationWithOpenConfiguration(
                answer.error.message,
                lookup.configurationPath,
                {
                    configurationName: lookup.configurationName,
                    language: lookup.language,
                    backendPart: lookup.newConfigurationBackendPart,
                },
            );
        } else {
            void vscode.window.showInformationMessage(answer.error.message);
        }
        return undefined;
    }
    return answer.description;
}

/**
 * Lets the user pick the values to capture, `storedCapture` ticked, and stores the target in the chosen configuration.
 * Returns whether it was stored; if not, the user cancelled or was told why.
 */
export async function pickCaptureAndStoreTarget(
    target: TargetDescription,
    storedCapture: readonly string[] | undefined,
    lookup: TargetLookup,
    chosen: ChosenConfiguration,
): Promise<boolean> {
    const capture = await pickCapture(target, storedCapture);
    if (!capture) {
        return false;
    }
    return addOrReplaceTargetInFile(lookup.configurationPath, chosen, {
        signature: target.signature,
        displayName: target.displayName,
        file: relative(lookup.workspaceFolderPath, lookup.sourceFile).split(sep).join('/'),
        capture,
        captureNames: captureNamesOf(target, capture),
    });
}
