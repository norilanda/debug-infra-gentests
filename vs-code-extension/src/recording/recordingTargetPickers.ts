import * as vscode from 'vscode';
import type {
    RecordingConfiguration,
    RecordingConfigurationFile,
} from '../model/recordingConfiguration';
import type { TargetDescription } from '../model/targetDescription';
import { captureChoices, type CaptureChoice } from './captureChoices';
import {
    backendPartSources,
    newConfigurationName,
    newConfigurationNameProblem,
} from './recordingConfigurationFile';

/**
 * Where the new target goes: a configuration in the file, or a new one with `name`, which starts with the backend part
 * of `optionsFrom`, if given.
 */
export type ConfigurationChoice =
    | { kind: 'existing'; configuration: RecordingConfiguration }
    | { kind: 'new'; name: string; optionsFrom?: RecordingConfiguration };

const pickerTitle = 'Add as Recording Target';

type ConfigurationQuickPickItem = vscode.QuickPickItem & { configuration?: RecordingConfiguration };

/**
 * The configuration of `language` that the target goes into: one the user picks, or a new one with a name the user
 * types. A new one, named after the workspace folder, when there is none. `undefined` when the user cancelled.
 */
export async function pickConfiguration(
    file: RecordingConfigurationFile,
    language: string,
    workspaceFolderName: string,
): Promise<ConfigurationChoice | undefined> {
    const candidates = file.configurations.filter((c) => c.language === language);
    // Names of every language count, since each configuration has its own run folder
    const takenNames = file.configurations.map((c) => c.name);
    const suggestedName = newConfigurationName(workspaceFolderName, takenNames);
    if (candidates.length === 0) {
        return { kind: 'new', name: suggestedName };
    }
    // Shown for a single configuration too, so a second one can be made
    const items: ConfigurationQuickPickItem[] = [
        ...candidates.map((configuration) => ({
            label: configuration.name,
            description: targetCountText(configuration.targets.length),
            configuration,
        })),
        { label: '', kind: vscode.QuickPickItemKind.Separator },
        { label: '$(add) New Configuration…', description: 'records into a run folder of its own' },
    ];
    const picked = await vscode.window.showQuickPick(items, {
        title: pickerTitle,
        placeHolder: 'Choose the recording configuration the target goes into',
    });
    if (!picked) {
        return undefined;
    }
    if (picked.configuration) {
        return { kind: 'existing', configuration: picked.configuration };
    }
    const name = await vscode.window.showInputBox({
        title: pickerTitle,
        prompt: 'Name of the new recording configuration. It also names the folder of its runs.',
        value: suggestedName,
        validateInput: (value) => newConfigurationNameProblem(value.trim(), takenNames),
    });
    if (name === undefined) {
        return undefined;
    }
    const optionsFrom = await pickConfigurationToCopyOptionsFrom(candidates, language);
    if (optionsFrom === 'cancelled') {
        return undefined;
    }
    return { kind: 'new', name: name.trim(), optionsFrom };
}

/**
 * The configuration whose backend part (e.g. how to start the program) a new one copies: the only one that has one,
 * or the one the user picks when they differ. `undefined` for the backend's defaults.
 */
async function pickConfigurationToCopyOptionsFrom(
    candidates: readonly RecordingConfiguration[],
    language: string,
): Promise<RecordingConfiguration | undefined | 'cancelled'> {
    const sources = backendPartSources(candidates, language);
    if (sources.length <= 1) {
        return sources[0];
    }
    const items: ConfigurationQuickPickItem[] = [
        ...sources.map((configuration) => ({
            label: configuration.name,
            detail: JSON.stringify(configuration[language]),
            configuration,
        })),
        { label: '', kind: vscode.QuickPickItemKind.Separator },
        { label: "Use the backend's defaults", description: `no "${language}" part` },
    ];
    const picked = await vscode.window.showQuickPick(items, {
        title: pickerTitle,
        placeHolder: `Choose the configuration whose "${language}" options the new one copies`,
    });
    return picked ? picked.configuration : 'cancelled';
}

export function targetCountText(count: number): string {
    return count === 1 ? '1 target' : `${count} targets`;
}

type CaptureQuickPickItem = vscode.QuickPickItem & { choice?: CaptureChoice };

/** The `captureKey`s the user ticked, or `undefined` when they cancelled. */
export async function pickCapture(
    target: TargetDescription,
    storedCapture: readonly string[] | undefined,
): Promise<string[] | undefined> {
    const choices = captureChoices(target, storedCapture);
    if (choices.length === 0) {
        return [];
    }
    const items: CaptureQuickPickItem[] = [];
    for (const [kind, separatorLabel] of [
        ['argument', 'Arguments'],
        ['field', 'Fields'],
    ] as const) {
        const ofKind = choices.filter((choice) => choice.kind === kind);
        if (ofKind.length > 0) {
            items.push({ label: separatorLabel, kind: vscode.QuickPickItemKind.Separator });
            items.push(
                ...ofKind.map((choice) => ({
                    label: choice.label,
                    description: choice.description,
                    picked: choice.picked,
                    choice,
                })),
            );
        }
    }
    const picked = await vscode.window.showQuickPick(items, {
        title: target.displayName,
        placeHolder: 'Choose the values to record at each call, then press Enter',
        canPickMany: true,
    });
    return picked?.flatMap((item) => (item.choice ? [item.choice.captureKey] : []));
}
