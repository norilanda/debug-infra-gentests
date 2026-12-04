import { stat } from 'node:fs/promises';
import * as vscode from 'vscode';
import { formatDate } from '../helpers';
import { contractFileNames } from '../model/constants';
import { DEFAULT_MAX_DEPTH, findRuns, type OpenableRunNode, type RunNode } from '../runs/discovery';
import { displayType, type CapturedIdentifier, type RunSummary, type Target } from '../model/run';
import { configuredOutputRoot } from '../settings';
import { icons } from './icons';

/** A row inside an expanded run: one line of its summary. */
interface DetailNode {
    kind: 'detail';
    label: string;
    description?: string;
    tooltip?: string;
    icon?: vscode.ThemeIcon;
    /** Run when the row is clicked. */
    command?: vscode.Command;
    children?: DetailNode[];
}

export type RunsTreeNode = RunNode | DetailNode;

type ViewState = 'noRoot' | 'missingRoot' | 'empty' | 'runs';

/** Lists runs from the configured output root. */
export class RunsTreeProvider implements vscode.TreeDataProvider<RunsTreeNode> {
    private readonly changed = new vscode.EventEmitter<void>();
    readonly onDidChangeTreeData = this.changed.event;

    /** Items directly under the output root. Loaded on first use, cleared by refresh(). */
    private topLevelRunsAndFolders: Promise<RunNode[]> | undefined;

    /** Stops the scan that `topLevelRunsAndFolders` is waiting for. */
    private scanAbort: AbortController | undefined;

    refresh(): void {
        this.scanAbort?.abort();
        this.scanAbort = undefined;
        this.topLevelRunsAndFolders = undefined;
        this.changed.fire();
    }

    getTreeItem(node: RunsTreeNode): vscode.TreeItem {
        switch (node.kind) {
            case 'folder':
                return folderItem(node);
            case 'run':
                return runItem(node);
            case 'detail':
                return detailItem(node);
        }
    }

    getChildren(node?: RunsTreeNode): RunsTreeNode[] | Promise<RunsTreeNode[]> {
        if (!node) {
            if (!this.topLevelRunsAndFolders) {
                this.scanAbort = new AbortController();
                this.topLevelRunsAndFolders = this.loadTopLevelRunsAndFolders(
                    this.scanAbort.signal,
                );
            }
            return this.topLevelRunsAndFolders;
        }

        switch (node.kind) {
            case 'folder':
                return node.children;
            case 'run':
                return isOpenableRun(node) ? runDetails(node) : [];
            case 'detail':
                return node.children ?? [];
        }
    }

    private async loadTopLevelRunsAndFolders(signal: AbortSignal): Promise<RunNode[]> {
        const root = configuredOutputRoot();
        let state: ViewState;
        let runs: RunNode[] = [];

        if (!root) {
            state = 'noRoot';
        } else if (!(await isDirectory(root))) {
            state = 'missingRoot';
        } else {
            runs = await findRuns(root, DEFAULT_MAX_DEPTH, signal);
            state = runs.length > 0 ? 'runs' : 'empty';
        }

        if (!signal.aborted) {
            void vscode.commands.executeCommand('setContext', 'autoDebugger.runsView', state);
        }
        return runs;
    }
}

async function isDirectory(path: string): Promise<boolean> {
    try {
        return (await stat(path)).isDirectory();
    } catch {
        return false;
    }
}

function folderItem(node: Extract<RunNode, { kind: 'folder' }>): vscode.TreeItem {
    const item = new vscode.TreeItem(node.name, vscode.TreeItemCollapsibleState.Expanded);
    item.iconPath = vscode.ThemeIcon.Folder;
    item.tooltip = node.path;
    return item;
}

function runItem(node: Extract<RunNode, { kind: 'run' }>): vscode.TreeItem {
    const item = new vscode.TreeItem(node.name, vscode.TreeItemCollapsibleState.Collapsed);
    item.contextValue = node.load.ok ? 'run' : 'brokenRun';

    if (!node.load.ok) {
        item.collapsibleState = vscode.TreeItemCollapsibleState.None;
        item.iconPath = icons.broken;
        item.description = node.load.reason;
        item.tooltip = `${node.path}\n\nCannot open this run: ${node.load.reason}`;
        return item;
    }

    const run = node.load.run;
    item.iconPath = run.status === 'ok' ? icons.ok : icons.failed;
    item.description = `${targetsSummary(run)} · ${formatDate(run.createdAt)}`;
    item.tooltip = runTooltip(run, node.path);
    return item;
}

/** Whether the row is a run whose run.json was read without errors, so its trace can be opened. */
export function isOpenableRun(node: RunsTreeNode): node is OpenableRunNode {
    return node.kind === 'run' && node.load.ok;
}

function detailItem(node: DetailNode): vscode.TreeItem {
    const item = new vscode.TreeItem(
        node.label,
        node.children?.length
            ? vscode.TreeItemCollapsibleState.Expanded
            : vscode.TreeItemCollapsibleState.None,
    );
    item.description = node.description;
    item.tooltip = node.tooltip;
    item.iconPath = node.icon;
    item.command = node.command;
    return item;
}

/** The signature of a run's only target, or of its first one and how many more there are. */
function targetsSummary(run: RunSummary): string {
    const [first, ...rest] = run.targets;
    return rest.length === 0 ? first.signature : `${first.signature} +${rest.length} more`;
}

function runTooltip(run: RunSummary, path: string): string {
    const lines = [
        ...run.targets.map((t) => `Target: ${t.signature}`),
        `Language: ${run.language}`,
        `Calls: ${run.counts?.calls ?? 'unknown'}`,
        `Tests: ${run.counts?.tests ?? 'unknown'}`,
        `Trace mode: ${run.traceMode ?? 'not given'}`,
        `Status: ${run.status}`,
        `Created: ${formatDate(run.createdAt)}`,
        `Directory: ${path}`,
    ];
    if (run.error) {
        lines.push('', `Error: ${run.error}`);
    }
    return lines.join('\n');
}

function runDetails(runNode: OpenableRunNode): DetailNode[] {
    const run = runNode.load.run;
    const files = runNode.files;
    const details: DetailNode[] = [];
    if (run.status === 'failed') {
        details.push({
            kind: 'detail',
            label: 'Failed',
            description: run.error ?? 'no reason given',
            tooltip: run.error,
            icon: icons.failed,
        });
    }
    // A run of one target lists its arguments and fields directly; a run of several lists them under each target.
    const singleTarget = run.targets.length === 1 ? run.targets[0] : undefined;
    if (singleTarget) {
        details.push({ kind: 'detail', label: 'Target', description: singleTarget.signature });
    }
    details.push(
        { kind: 'detail', label: 'Language', description: run.language },
        { kind: 'detail', label: 'Trace mode', description: run.traceMode ?? 'not given' },
        { kind: 'detail', label: 'Created', description: formatDate(run.createdAt) },
    );
    if (run.counts?.calls !== undefined) {
        details.push({ kind: 'detail', label: 'Calls', description: String(run.counts.calls) });
    }
    if (run.counts?.tests !== undefined) {
        details.push({
            kind: 'detail',
            label: 'Tests',
            description: String(run.counts.tests),
            ...(files.tests && {
                tooltip: 'Show the tests in the Testing view',
                icon: icons.tests,
                command: {
                    command: 'autoDebugger.showTestsOfRun',
                    title: 'Show Tests',
                    arguments: [runNode],
                },
            }),
        });
    }

    if (singleTarget) {
        details.push(...capturedGroups(run, singleTarget));
    } else {
        for (const target of run.targets) {
            details.push({
                kind: 'detail',
                label: 'Target',
                description: target.signature,
                children: capturedGroups(run, target),
            });
        }
    }

    const missing: [boolean, string, string][] = [
        [files.trace, contractFileNames.trace, 'The recorded calls cannot be shown.'],
        [files.tests, contractFileNames.tests, 'No generated tests are listed for this run.'],
        [files.results, contractFileNames.results, 'No test results are available for this run.'],
    ];
    for (const [present, file, effect] of missing) {
        if (!present) {
            details.push({
                kind: 'detail',
                label: `No ${file}`,
                description: effect,
                tooltip: `The run directory has no ${file}. ${effect}`,
                icon: icons.missingFile,
            });
        }
    }
    return details;
}

/** The Arguments and Fields groups of one target; a group without items is left out. */
function capturedGroups(run: RunSummary, target: Target): DetailNode[] {
    const group = (kind: CapturedIdentifier['kind'], label: string): DetailNode[] => {
        const items = target.captured.filter((c) => c.kind === kind);
        if (items.length === 0) {
            return [];
        }
        return [
            {
                kind: 'detail',
                label,
                children: items.map((c) => ({
                    kind: 'detail',
                    label: c.name,
                    description: displayType(run, c.type),
                    tooltip: c.type,
                    icon: kind === 'argument' ? icons.argument : icons.field,
                })),
            },
        ];
    };
    return [...group('argument', 'Arguments'), ...group('field', 'Fields')];
}
