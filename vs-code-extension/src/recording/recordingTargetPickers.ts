import * as vscode from 'vscode';
import type {
    RecordingConfiguration,
    RecordingConfigurationFile,
} from '../model/recordingConfiguration';
import type { TargetDescription } from '../model/targetDescription';
import { captureChoices, type CaptureChoice } from './captureChoices';
import { newConfigurationName } from './recordingConfigurationFile';

/** Where the new target goes: a configuration in the file, or a new one with `name`. */
export type ConfigurationChoice =
    { kind: 'existing'; configuration: RecordingConfiguration } | { kind: 'new'; name: string };

/**
 * The configuration of `language` that the target goes into: the only one, or the one the user picks when there are
 * several. A new one, named after the workspace folder, when there is none. `undefined` when the user cancelled.
 */
export async function pickConfiguration(
    file: RecordingConfigurationFile,
    language: string,
    workspaceFolderName: string,
): Promise<ConfigurationChoice | undefined> {
    const candidates = file.configurations.filter((c) => c.language === language);
    if (candidates.length === 0) {
        const takenNames = file.configurations.map((c) => c.name);
        return { kind: 'new', name: newConfigurationName(workspaceFolderName, takenNames) };
    }
    if (candidates.length === 1) {
        return { kind: 'existing', configuration: candidates[0] };
    }
    const picked = await vscode.window.showQuickPick(
        candidates.map((configuration) => ({
            label: configuration.name,
            description: targetCountText(configuration.targets.length),
            configuration,
        })),
        {
            title: 'Add as Recording Target',
            placeHolder: 'Choose the recording configuration the target goes into',
        },
    );
    return picked && { kind: 'existing', configuration: picked.configuration };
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
