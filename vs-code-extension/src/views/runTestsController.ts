import { join } from 'node:path';
import * as vscode from 'vscode';
import {
    repeatedCallsText,
    testDisplayName,
    testsByGroupName,
    type GeneratedTest,
} from '../model/tests';
import { loadTestsOfRun } from '../runs/activeRunLoader';
import type { OpenableRunNode } from '../runs/discovery';
import type { TestsLoad } from '../runs/testsJsonLoader';
import type { TraceLoad } from '../runs/traceJsonLoader';

/**
 * Lists the tests of the active run in VS Code's Testing view, grouped by their group (e.g. the test class). Opening
 * another run replaces them.
 */
export class RunTestsController implements vscode.Disposable {
    private readonly controller = vscode.tests.createTestController(
        'autoDebugger.tests',
        'Auto Debugger',
    );

    /** Checked when a read finishes, so a slow read of an earlier run doesn't replace a later one. */
    private latestShowRequestId = 0;

    /** The directory of the run whose tests are listed. */
    private shownRunPath: string | undefined;

    isShowingTestsOf(run: OpenableRunNode): boolean {
        return this.shownRunPath === run.path;
    }

    async showTestsOfRun(run: OpenableRunNode, trace: TraceLoad): Promise<void> {
        const requestId = ++this.latestShowRequestId;
        let tests: TestsLoad | undefined;
        try {
            tests = await loadTestsOfRun(run, trace);
        } catch (e) {
            tests = { ok: false, reason: `Cannot read the tests: ${(e as Error).message}` };
        }
        if (requestId !== this.latestShowRequestId) {
            return;
        }
        this.shownRunPath = run.path;
        if (tests === undefined) {
            this.controller.items.replace([]);
        } else if (!tests.ok) {
            this.controller.items.replace([this.unreadableTestsItem(run, tests.reason)]);
        } else {
            this.controller.items.replace(this.testItemsByGroup(run, tests.tests.tests));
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
        this.controller.dispose();
    }

    private testItemsByGroup(run: OpenableRunNode, tests: GeneratedTest[]): vscode.TestItem[] {
        const topLevelItems: vscode.TestItem[] = [];
        for (const [groupName, groupTests] of testsByGroupName(tests)) {
            const testItems = groupTests.map((test) => this.testItem(run, test));
            if (groupName === undefined) {
                topLevelItems.push(...testItems);
                continue;
            }
            // Prefixed so a group can't take the id of an ungrouped test next to it
            const groupItem = this.controller.createTestItem(`group:${groupName}`, groupName);
            groupItem.children.replace(testItems);
            topLevelItems.push(groupItem);
        }
        return topLevelItems;
    }

    private testItem(run: OpenableRunNode, test: GeneratedTest): vscode.TestItem {
        const fileUri = test.location
            ? vscode.Uri.file(join(run.path, test.location.file))
            : undefined;
        const item = this.controller.createTestItem(test.testId, testDisplayName(test), fileUri);
        item.description = repeatedCallsText(test);

        if (test.location?.line !== undefined) {
            const line = test.location.line - 1;
            item.range = new vscode.Range(line, 0, line, 0);
        }
        return item;
    }

    /** One item that shows why the tests can't be listed, instead of an empty view. */
    private unreadableTestsItem(run: OpenableRunNode, reason: string): vscode.TestItem {
        const item = this.controller.createTestItem(
            'tests.json',
            `Tests of ${run.name} can't be shown`,
        );
        item.error = reason;
        return item;
    }
}
