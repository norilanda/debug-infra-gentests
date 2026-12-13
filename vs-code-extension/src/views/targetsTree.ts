import { join } from 'node:path';
import * as vscode from 'vscode';
import { recordingConfigurationRelativePath } from '../model/constants';
import { readRecordingConfigurationFile } from '../recording/recordingConfigurationFile';
import {
    targetsViewContent,
    type TargetsViewContent,
    type TargetsViewRow,
} from '../recording/targetsViewRows';
import { icons } from './icons';

/** The view shows the configuration file of the first workspace folder; `undefined` without an open folder. */
export function targetsViewFolderPath(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

/**
 * Lists the recording configurations of `.vscode/auto-debugger.json` in the first workspace folder and their targets.
 * Follows the file, also when it is edited by hand.
 */
export class TargetsTreeProvider
    implements vscode.TreeDataProvider<TargetsViewRow>, vscode.Disposable
{
    private readonly changed = new vscode.EventEmitter<void>();
    readonly onDidChangeTreeData = this.changed.event;

    /** Loaded on first use, cleared by refresh(). */
    private content: Promise<TargetsViewContent> | undefined;

    /** Counts refreshes, so a slow read started before a refresh doesn't set the context key after it. */
    private generation = 0;

    private watcher: vscode.FileSystemWatcher | undefined;
    private readonly folderSubscription: vscode.Disposable;

    /** Its row says so while it is being recorded. */
    private recordingConfigurationName: string | undefined;

    /** Shows why the file can't be used, above the welcome message. */
    view: vscode.TreeView<TargetsViewRow> | undefined;

    constructor() {
        this.watchConfigurationFile();
        this.folderSubscription = vscode.workspace.onDidChangeWorkspaceFolders(() => {
            this.watchConfigurationFile();
            this.refresh();
        });
    }

    refresh(): void {
        this.generation++;
        this.content = undefined;
        this.changed.fire();
    }

    showRecording(configurationName: string | undefined): void {
        this.recordingConfigurationName = configurationName;
        this.changed.fire();
    }

    getTreeItem(row: TargetsViewRow): vscode.TreeItem {
        if (row.kind === 'configuration') {
            const item = new vscode.TreeItem(row.label, vscode.TreeItemCollapsibleState.Expanded);
            item.description =
                row.configuration.name === this.recordingConfigurationName
                    ? `${row.description} · recording…`
                    : row.description;
            item.contextValue = 'configuration';
            item.iconPath = icons.configuration;
            return item;
        }
        const item = new vscode.TreeItem(row.label, vscode.TreeItemCollapsibleState.None);
        item.description = row.description;
        item.tooltip = row.tooltip;
        item.contextValue = 'target';
        item.iconPath = icons.target;
        item.command = {
            command: 'autoDebugger.goToTarget',
            title: 'Go to Target',
            arguments: [row],
        };
        return item;
    }

    async getChildren(row?: TargetsViewRow): Promise<TargetsViewRow[]> {
        if (row) {
            return row.kind === 'configuration' ? row.targets : [];
        }
        this.content ??= this.loadContent(this.generation);
        return (await this.content).configurations;
    }

    dispose(): void {
        this.watcher?.dispose();
        this.folderSubscription.dispose();
        this.changed.dispose();
    }

    private async loadContent(generation: number): Promise<TargetsViewContent> {
        const folderPath = targetsViewFolderPath();
        const path = folderPath && join(folderPath, recordingConfigurationRelativePath);
        const content: TargetsViewContent = path
            ? targetsViewContent(await readRecordingConfigurationFile(path))
            : { state: 'noFolder', configurations: [] };
        if (generation === this.generation) {
            void vscode.commands.executeCommand(
                'setContext',
                'autoDebugger.targetsView',
                content.state,
            );
            if (this.view) {
                this.view.message =
                    content.problem &&
                    `${recordingConfigurationRelativePath} can't be used: ${content.problem}`;
            }
        }
        return content;
    }

    private watchConfigurationFile(): void {
        this.watcher?.dispose();
        this.watcher = undefined;
        const folder = vscode.workspace.workspaceFolders?.[0];
        if (!folder) {
            return;
        }
        this.watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(folder, recordingConfigurationRelativePath),
        );
        const refresh = () => this.refresh();
        this.watcher.onDidCreate(refresh);
        this.watcher.onDidChange(refresh);
        this.watcher.onDidDelete(refresh);
    }
}
