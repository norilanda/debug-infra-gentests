import { join } from 'node:path';
import * as vscode from 'vscode';
import { showErrorWithConfigureAction } from '../backend/backendMessages';
import type { DescribeTargetCommandRunner } from '../backend/describeTargetCommandRunner';
import { recordingConfigurationRelativePath } from '../model/constants';
import { configuredBackendCommand } from '../settings';
import { targetsViewFolderPath } from '../views/targetsTree';
import { describeTargetOrShowMessage, pickCaptureAndStoreTarget } from './describeAndStoreTarget';
import {
    openConfigurationFile,
    readConfigurationOrShowError,
    removeTargetFromFile,
    saveConfigurationIfChanged,
    writeConfigurationOrShowError,
} from './recordingConfigurationEditor';
import { findTarget, readRecordingConfigurationFile } from './recordingConfigurationFile';
import { findTargetSymbol, type ProcedureSymbol } from './targetSymbolMatching';
import type { ConfigurationRow, TargetRow } from './targetsViewRows';

const procedureSymbolKinds = new Set([
    vscode.SymbolKind.Method,
    vscode.SymbolKind.Constructor,
    vscode.SymbolKind.Function,
]);

type ProcedureSymbolInEditor = ProcedureSymbol & { range: vscode.Range };

/** The actions of the Targets view, on the configuration file of the first workspace folder. */
export class TargetsViewCommands {
    constructor(private readonly describeTargetCommand: DescribeTargetCommandRunner) {}

    /** Opens the target's file at its method, or at the top when the method isn't found. */
    async goToTarget(row: TargetRow): Promise<void> {
        const document = await this.openTargetFile(row);
        if (!document) {
            return;
        }
        const symbol = await findTargetSymbolInDocument(document, row);
        const position = symbol?.range.start ?? new vscode.Position(0, 0);
        await vscode.window.showTextDocument(document, {
            selection: new vscode.Range(position, position),
        });
    }

    /** Asks the backend for the target's capturable values again and lets the user change the choice. */
    async changeCapturedValues(row: TargetRow): Promise<void> {
        const workspaceFolderPath = targetsViewFolderPath();
        if (!workspaceFolderPath) {
            return;
        }
        const configurationPath = join(workspaceFolderPath, recordingConfigurationRelativePath);
        const { language, name: configurationName } = row.configuration;
        const command = configuredBackendCommand(language);
        if (!command) {
            void showErrorWithConfigureAction(
                language,
                `No backend is set for ${language} in the Auto Debugger: Backends setting, so the values of ${row.label} can't be looked up.`,
            );
            return;
        }
        const document = await this.openTargetFile(row);
        if (!document) {
            return;
        }
        const symbol = await findTargetSymbolInDocument(document, row);
        if (!symbol) {
            void vscode.window.showInformationMessage(
                `${row.label} was not found in ${row.target.file}. Put the cursor inside the method and run Add as Recording Target: it changes the captured values of a target that is already there.`,
            );
            return;
        }

        if (!(await saveConfigurationIfChanged(configurationPath))) {
            return;
        }
        // The backend reads the file from disk
        if (document.isDirty && !(await document.save())) {
            void vscode.window.showErrorMessage(
                `${document.fileName} could not be saved, so the method can't be looked up.`,
            );
            return;
        }
        const file = await readConfigurationOrShowError(configurationPath);
        if (!file) {
            return;
        }
        const configuration = file.configurations.find((c) => c.name === configurationName);
        const storedTarget = findTarget(configuration, row.target.signature);
        if (!storedTarget) {
            void vscode.window.showWarningMessage(
                `${row.label} is no longer in the recording configuration "${configurationName}".`,
            );
            return;
        }

        const lookup = {
            command,
            language,
            sourceFile: document.uri.fsPath,
            line: symbol.line + 1,
            workspaceFolderPath,
            configurationPath,
            configurationName,
            optionsConfigurationName: configurationName,
        };
        const target = await describeTargetOrShowMessage(this.describeTargetCommand, lookup);
        if (!target) {
            return;
        }
        // Another method of the same name may have been found, e.g. an overload
        if (target.signature !== storedTarget.signature) {
            void vscode.window.showInformationMessage(
                `The method found in ${row.target.file} is ${target.displayName}, not ${row.label}. Put the cursor inside ${row.label} and run Add as Recording Target.`,
            );
            return;
        }
        await pickCaptureAndStoreTarget(target, storedTarget.capture, lookup, {
            name: configurationName,
            language,
            isNew: false,
        });
    }

    async removeTarget(row: TargetRow): Promise<void> {
        const workspaceFolderPath = targetsViewFolderPath();
        if (workspaceFolderPath) {
            await removeTargetFromFile(
                join(workspaceFolderPath, recordingConfigurationRelativePath),
                row.configuration.name,
                row.target.signature,
            );
        }
    }

    /** Opens the file at `row`'s configuration; from the view title, creates the file first if it isn't there. */
    async openConfiguration(row?: ConfigurationRow): Promise<void> {
        const workspaceFolderPath = targetsViewFolderPath();
        if (!workspaceFolderPath) {
            void vscode.window.showInformationMessage(
                `Open a folder first: the recording configuration is ${recordingConfigurationRelativePath} in it.`,
            );
            return;
        }
        const configurationPath = join(workspaceFolderPath, recordingConfigurationRelativePath);
        const load = await readRecordingConfigurationFile(configurationPath);
        if (
            load.ok &&
            !load.exists &&
            !(await writeConfigurationOrShowError(configurationPath, load.file))
        ) {
            return;
        }
        await openConfigurationFile(configurationPath, row?.configuration.name);
    }

    /** The target's source file, or `undefined` after telling the user why it can't be opened. */
    private async openTargetFile(row: TargetRow): Promise<vscode.TextDocument | undefined> {
        const workspaceFolderPath = targetsViewFolderPath();
        if (!workspaceFolderPath) {
            return undefined;
        }
        if (!row.target.file) {
            void vscode.window.showInformationMessage(
                `${row.label} has no "file" in ${recordingConfigurationRelativePath}, so its method can't be found. Put the cursor inside the method and run Add as Recording Target.`,
            );
            return undefined;
        }
        try {
            return await vscode.workspace.openTextDocument(
                vscode.Uri.file(join(workspaceFolderPath, row.target.file)),
            );
        } catch (e) {
            void vscode.window.showErrorMessage(
                `${row.target.file} could not be opened: ${(e as Error).message}`,
            );
            return undefined;
        }
    }
}

/** `undefined` also when the language has no document symbols, e.g. while its extension is still starting. */
async function findTargetSymbolInDocument(
    document: vscode.TextDocument,
    row: TargetRow,
): Promise<ProcedureSymbolInEditor | undefined> {
    if (!row.target.displayName) {
        return undefined;
    }
    const symbols = await vscode.commands.executeCommand<
        (vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined
    >('vscode.executeDocumentSymbolProvider', document.uri);
    const procedures: ProcedureSymbolInEditor[] = [];
    const collect = (
        symbol: vscode.DocumentSymbol | vscode.SymbolInformation,
        parentName: string | undefined,
    ) => {
        if (procedureSymbolKinds.has(symbol.kind)) {
            procedures.push(procedureSymbol(symbol, parentName));
        }
        if ('children' in symbol) {
            symbol.children.forEach((child) => collect(child, symbol.name));
        }
    };
    symbols?.forEach((symbol) => collect(symbol, undefined));
    return findTargetSymbol(procedures, row.target.displayName);
}

function procedureSymbol(
    symbol: vscode.DocumentSymbol | vscode.SymbolInformation,
    parentName: string | undefined,
): ProcedureSymbolInEditor {
    const fullRange = 'location' in symbol ? symbol.location.range : symbol.range;
    const nameRange = 'selectionRange' in symbol ? symbol.selectionRange : fullRange;
    // A flat SymbolInformation has only the whole declaration, which may start at a comment above the method, so the
    // backend gets its last line, the closing brace, instead
    const hasNameRange = !nameRange.isEqual(fullRange);
    const containerName =
        'containerName' in symbol && symbol.containerName ? symbol.containerName : parentName;
    return {
        name: symbol.name,
        containerName,
        line: hasNameRange ? nameRange.start.line : fullRange.end.line,
        range: nameRange,
    };
}
