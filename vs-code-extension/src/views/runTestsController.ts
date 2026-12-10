import { join } from 'node:path';
import * as vscode from 'vscode';
import { contractFileNames } from '../model/constants';
import { shownResultsByTestId, type ShownTestResult } from '../model/results';
import {
    repeatedCallsText,
    testDisplayName,
    testsByGroupName,
    type GeneratedTest,
} from '../model/tests';
import { loadResultsOfRun, loadTestsOfRun } from '../runs/activeRunLoader';
import type { OpenableRunNode } from '../runs/discovery';
import type { ResultsLoad } from '../runs/resultsJsonLoader';
import type { TestsLoad } from '../runs/testsJsonLoader';
import type { TraceLoad } from '../runs/traceJsonLoader';

/**
 * Lists the tests of the active run in VS Code's Testing view, grouped by their group (e.g. the test class), with their
 * last results from results.json. Opening another run replaces them.
 */
export class RunTestsController implements vscode.Disposable {
    private readonly controller = vscode.tests.createTestController(
        'autoDebugger.tests',
        'Auto Debugger',
    );

    /** Checked when a read finishes, so a slow read of an earlier run doesn't replace a later one. */
    private latestShowRequestId = 0;

    /** The run whose tests are listed, with the trace they were checked against, to list them again when files change. */
    private shownRun: { run: OpenableRunNode; trace: TraceLoad } | undefined;

    /** Watches tests.json and results.json of the shown run, e.g. for tests run from a terminal. */
    private shownRunFilesWatcher: vscode.FileSystemWatcher | undefined;

    /** Waits for the backend to finish writing several files before reading them again. */
    private reloadTimer: ReturnType<typeof setTimeout> | undefined;

    isShowingTestsOf(run: OpenableRunNode): boolean {
        return this.shownRun?.run.path === run.path;
    }

    /** Reads tests.json and results.json again if the run in `runPath` is the shown one. */
    async reloadTestsOfRun(runPath: string): Promise<void> {
        if (this.shownRun?.run.path === runPath) {
            await this.showTestsOfRun(this.shownRun.run, this.shownRun.trace);
        }
    }

    async showTestsOfRun(run: OpenableRunNode, trace: TraceLoad): Promise<void> {
        const requestId = ++this.latestShowRequestId;
        let tests: TestsLoad | undefined;
        let results: ResultsLoad | undefined;
        try {
            tests = await loadTestsOfRun(run, trace);
        } catch (e) {
            tests = { ok: false, reason: `Cannot read the tests: ${(e as Error).message}` };
        }

        if (tests?.ok) {
            try {
                results = await loadResultsOfRun(run, tests.tests);
            } catch (e) {
                results = { ok: false, reason: `Cannot read the results: ${(e as Error).message}` };
            }
        }

        if (requestId !== this.latestShowRequestId) {
            return;
        }
        if (!this.isShowingTestsOf(run)) {
            this.watchFilesOfRun(run);
        }
        this.shownRun = { run, trace };
        if (tests === undefined) {
            this.controller.items.replace([]);
            return;
        }
        if (!tests.ok) {
            this.controller.items.replace([
                this.problemItem(run, `Tests of ${run.name} can't be shown`, tests.reason),
            ]);
            return;
        }

        const testItemsById = new Map<string, vscode.TestItem>();
        const topLevelItems = this.testItemsByGroup(run, tests.tests.tests, testItemsById);
        if (results !== undefined && !results.ok) {
            topLevelItems.push(
                this.problemItem(run, `Results of ${run.name} can't be shown`, results.reason),
            );
        }
        // Without tests, no test item can carry the run-level error
        if (results?.ok && results.results.error && testItemsById.size === 0) {
            topLevelItems.push(
                this.problemItem(
                    run,
                    `Tests of ${run.name} didn't run`,
                    results.results.error.message,
                ),
            );
        }
        this.controller.items.replace(topLevelItems);
        if (results?.ok) {
            const shownResults = shownResultsByTestId(results.results, [...testItemsById.keys()]);
            this.showResults(run, testItemsById, shownResults);
        }
    }

    /** Opens the Testing view with the first test of each group in sight, so the tests aren't hidden in a closed tree. */
    async revealTestsInTestingView(): Promise<void> {
        await vscode.commands.executeCommand('workbench.view.testing.focus');
        const topLevelItems: vscode.TestItem[] = [];
        this.controller.items.forEach((item) => topLevelItems.push(item));

        for (const item of topLevelItems) {
            let firstTest: vscode.TestItem | undefined;
            item.children.forEach((child) => (firstTest ??= child));
            await vscode.commands.executeCommand('vscode.revealTestInExplorer', firstTest ?? item);
        }
    }

    dispose(): void {
        clearTimeout(this.reloadTimer);
        this.shownRunFilesWatcher?.dispose();
        this.controller.dispose();
    }

    private watchFilesOfRun(run: OpenableRunNode): void {
        clearTimeout(this.reloadTimer);
        this.shownRunFilesWatcher?.dispose();
        const watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(
                vscode.Uri.file(run.path),
                `{${contractFileNames.tests},${contractFileNames.results}}`,
            ),
        );
        const scheduleReload = () => {
            clearTimeout(this.reloadTimer);
            this.reloadTimer = setTimeout(() => void this.reloadTestsOfRun(run.path), 300);
        };
        // The backend writes a temporary file and renames it, which some platforms report as a create
        watcher.onDidCreate(scheduleReload);
        watcher.onDidChange(scheduleReload);
        watcher.onDidDelete(scheduleReload);
        this.shownRunFilesWatcher = watcher;
    }

    /** Puts the results on the tests as one finished test run, the way VS Code shows results. */
    private showResults(
        run: OpenableRunNode,
        testItemsById: Map<string, vscode.TestItem>,
        shownResults: Map<string, ShownTestResult>,
    ): void {
        const testRun = this.controller.createTestRun(
            new vscode.TestRunRequest(),
            `Results of ${run.name}`,
            // results.json is read again whenever the run is opened or the file changes, so VS Code needn't keep them
            false,
        );
        for (const [testId, result] of shownResults) {
            const item = testItemsById.get(testId);
            if (item) {
                showResultOnItem(testRun, item, result);
            }
        }
        testRun.end();
    }

    /** Fills `testItemsById` with the test items it creates, so their results can be put on them. */
    private testItemsByGroup(
        run: OpenableRunNode,
        tests: GeneratedTest[],
        testItemsById: Map<string, vscode.TestItem>,
    ): vscode.TestItem[] {
        const topLevelItems: vscode.TestItem[] = [];
        for (const [groupName, groupTests] of testsByGroupName(tests)) {
            const testItems = groupTests.map((test) => {
                const item = this.testItem(run, test);
                testItemsById.set(test.testId, item);
                return item;
            });
            if (groupName === undefined) {
                topLevelItems.push(...testItems);
                continue;
            }
            // Prefixed so a group can't take the id of an ungrouped test next to it
            const groupItem = this.controller.createTestItem(
                runScopedItemId(run, `group:${groupName}`),
                groupName,
            );
            groupItem.children.replace(testItems);
            topLevelItems.push(groupItem);
        }
        return topLevelItems;
    }

    private testItem(run: OpenableRunNode, test: GeneratedTest): vscode.TestItem {
        const fileUri = test.location
            ? vscode.Uri.file(join(run.path, test.location.file))
            : undefined;
        const item = this.controller.createTestItem(
            runScopedItemId(run, `test:${test.testId}`),
            testDisplayName(test),
            fileUri,
        );
        item.description = repeatedCallsText(test);

        if (test.location?.line !== undefined) {
            const line = test.location.line - 1;
            item.range = new vscode.Range(line, 0, line, 0);
        }
        return item;
    }

    /**
     * One item that shows why a file of the run can't be used or its tests didn't run, instead of an empty or silently
     * incomplete view.
     */
    private problemItem(run: OpenableRunNode, label: string, reason: string): vscode.TestItem {
        const item = this.controller.createTestItem(
            runScopedItemId(run, `problem:${label}`),
            label,
        );
        item.error = reason;
        return item;
    }
}

/**
 * The item id with the run directory in front. VS Code shows the last result it has for an item id, so without it a
 * test of another run with the same testId would show that run's result.
 */
function runScopedItemId(run: OpenableRunNode, id: string): string {
    return `${run.path}\n${id}`;
}

function showResultOnItem(
    testRun: vscode.TestRun,
    item: vscode.TestItem,
    result: ShownTestResult,
): void {
    switch (result.state) {
        case 'passed':
            testRun.passed(item, result.durationMs);
            return;
        case 'skipped':
            testRun.skipped(item);
            return;
        case 'failed':
            testRun.failed(item, failureMessage(item, result), result.durationMs);
            return;
        case 'errored':
            testRun.errored(item, failureMessage(item, result), result.durationMs);
            return;
    }
}

function failureMessage(item: vscode.TestItem, result: ShownTestResult): vscode.TestMessage {
    const message = new vscode.TestMessage(result.messageText ?? '');
    if (item.uri && item.range) {
        message.location = new vscode.Location(item.uri, item.range);
    }
    return message;
}
