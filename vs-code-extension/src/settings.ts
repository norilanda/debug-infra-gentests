import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import * as vscode from 'vscode';

const section = 'autoDebugger';

export const outputRootSetting = `${section}.outputRoot`;
export const backendsSetting = `${section}.backends`;

/** `autoDebugger.outputRoot`, with `~` expanded and a relative path resolved against the first workspace folder. */
export function configuredOutputRoot(): string | undefined {
    const value = vscode.workspace.getConfiguration(section).get<string>('outputRoot', '').trim();
    return value ? resolveConfiguredPath(value) : undefined;
}

/**
 * The command `autoDebugger.backends` gives for runs of `language`, resolved like the output root. A bare name such as
 * `runner` is kept as it is, so it is looked up on the PATH.
 */
export function configuredBackendCommand(language: string): string | undefined {
    const backends = vscode.workspace
        .getConfiguration(section)
        .get<Record<string, unknown>>('backends', {});
    const value = backends[language];
    if (typeof value !== 'string' || !value.trim()) {
        return undefined;
    }
    const command = value.trim();
    const isBareName = !/[/\\]/.test(command);
    return isBareName ? command : resolveConfiguredPath(command);
}

/** Opens the Settings editor at `autoDebugger.backends`. */
export async function openBackendsSetting(): Promise<void> {
    await vscode.commands.executeCommand('workbench.action.openSettings', backendsSetting);
}

/** `value` with `~` expanded, and resolved against the first workspace folder if it is relative. */
function resolveConfiguredPath(value: string): string {
    const isInHome = value === '~' || value.startsWith('~/') || value.startsWith('~\\');
    const path = isInHome ? join(homedir(), value.slice(1)) : value;
    const workspace = vscode.workspace.workspaceFolders?.[0];
    return isAbsolute(path) || !workspace ? path : join(workspace.uri.fsPath, path);
}

/** Stores `path` as `autoDebugger.outputRoot`: in the workspace if a folder is open, else in the user settings. */
export async function saveOutputRoot(path: string): Promise<void> {
    const target = vscode.workspace.workspaceFolders
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
    await vscode.workspace.getConfiguration(section).update('outputRoot', path, target);
}
