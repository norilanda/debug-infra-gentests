/** The Testing view's items for the tests of a run, and their results put on them. */

import { join } from 'node:path';
import * as vscode from 'vscode';
import type { ShownTestResult } from '../model/results';
import {
    repeatedCallsText,
    testDisplayName,
    testsByGroupName,
    type GeneratedTest,
} from '../model/tests';
import type { OpenableRunNode } from '../runs/discovery';

/**
 * Fills `testItemsById` with the test items it creates, so their results can be put on them, and `testIdByItemId`,
 * so the tests a run request selects can be found.
 */
export function testItemsByGroup(
    controller: vscode.TestController,
    run: OpenableRunNode,
    tests: GeneratedTest[],
    testItemsById: Map<string, vscode.TestItem>,
    testIdByItemId: Map<string, string>,
): vscode.TestItem[] {
    const topLevelItems: vscode.TestItem[] = [];
    for (const [groupName, groupTests] of testsByGroupName(tests)) {
        const testItems = groupTests.map((test) => {
            const item = testItem(controller, run, test);
            testItemsById.set(test.testId, item);
            testIdByItemId.set(item.id, test.testId);
            return item;
        });
        if (groupName === undefined) {
            topLevelItems.push(...testItems);
            continue;
        }
        // Prefixed so a group can't take the id of an ungrouped test next to it
        const groupItem = controller.createTestItem(
            runScopedItemId(run, `group:${groupName}`),
            groupName,
        );
        groupItem.children.replace(testItems);
        topLevelItems.push(groupItem);
    }
    return topLevelItems;
}

function testItem(
    controller: vscode.TestController,
    run: OpenableRunNode,
    test: GeneratedTest,
): vscode.TestItem {
    const fileUri = test.location ? vscode.Uri.file(join(run.path, test.location.file)) : undefined;
    const item = controller.createTestItem(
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
export function problemItem(
    controller: vscode.TestController,
    run: OpenableRunNode,
    label: string,
    reason: string,
): vscode.TestItem {
    const item = controller.createTestItem(runScopedItemId(run, `problem:${label}`), label);
    item.error = reason;
    return item;
}

/**
 * The item id with the run directory in front. VS Code shows the last result it has for an item id, so without it a
 * test of another run with the same testId would show that run's result.
 */
function runScopedItemId(run: OpenableRunNode, id: string): string {
    return `${run.path}\n${id}`;
}

/** Puts the results on the tests as one finished test run, the way VS Code shows results. */
export function showResultsAsFinishedTestRun(
    controller: vscode.TestController,
    run: OpenableRunNode,
    testItemsById: Map<string, vscode.TestItem>,
    shownResults: Map<string, ShownTestResult>,
): void {
    const testRun = controller.createTestRun(
        new vscode.TestRunRequest(),
        `Results of ${run.name}`,
        // results.json is read again whenever the run is opened or the file changes, so VS Code needn't keep them
        false,
    );
    putResultsOnItems(testRun, testItemsById, shownResults, [...shownResults.keys()]);
    testRun.end();
}

/** Puts the result of each test in `testIds` that has one on its item. */
export function putResultsOnItems(
    testRun: vscode.TestRun,
    testItemsById: Map<string, vscode.TestItem>,
    shownResults: Map<string, ShownTestResult>,
    testIds: readonly string[],
): void {
    for (const testId of testIds) {
        const item = testItemsById.get(testId);
        const result = shownResults.get(testId);
        if (item && result) {
            showResultOnItem(testRun, item, result);
        }
    }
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
