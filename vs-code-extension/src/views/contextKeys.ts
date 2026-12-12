import * as vscode from 'vscode';

export const contextKeys = {
    traceHasCalls: 'autoDebugger.traceHasCalls',
    canStepBack: 'autoDebugger.canStepBack',
    canStepForward: 'autoDebugger.canStepForward',
    traceFocused: 'autoDebugger.traceFocused',
    runTestsInProgress: 'autoDebugger.runTestsInProgress',
    canRunTestOfSelectedCall: 'autoDebugger.canRunTestOfSelectedCall',
} as const;

export function setContextKey(
    key: (typeof contextKeys)[keyof typeof contextKeys],
    value: boolean,
): Thenable<unknown> {
    return vscode.commands.executeCommand('setContext', key, value);
}
