import * as vscode from 'vscode';

export const icons = {
    ok: new vscode.ThemeIcon('pass', new vscode.ThemeColor('testing.iconPassed')),
    failed: new vscode.ThemeIcon('error', new vscode.ThemeColor('testing.iconFailed')),
    broken: new vscode.ThemeIcon('warning', new vscode.ThemeColor('list.warningForeground')),
    missingFile: new vscode.ThemeIcon('info'),
    tests: new vscode.ThemeIcon('beaker'),
    argument: new vscode.ThemeIcon('symbol-parameter'),
    field: new vscode.ThemeIcon('symbol-field'),
    configuration: new vscode.ThemeIcon('settings-gear'),
    target: new vscode.ThemeIcon('symbol-method'),
};
