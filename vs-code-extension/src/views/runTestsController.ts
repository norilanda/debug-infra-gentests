import { join } from 'node:path';
import * as vscode from 'vscode';
import type { RunTestsCommandRunner } from '../backend/runTestsCommandRunner';
import { contractFileNames } from '../model/constants';
import { shownResultsByTestId, type ShownTestResult } from '../model/results';
import {
    repeatedCallsText,
    testDisplayName,
    testsByGroupName,
    type GeneratedTest,
} from '../model/tests';
import {
    loadResultsOfRun,
    loadTestsOfRun,
    testsAndResultsFileVersions,
} from '../runs/activeRunLoader';
import type { OpenableRunNode } from '../runs/discovery';
import type { ResultsLoad } from '../runs/resultsJsonLoader';
import type { TestsLoad } from '../runs/testsJsonLoader';
import type { TraceLoad } from '../runs/traceJsonLoader';

/** What `onDidChangeTestStates` tells: the tests of the shown run, their last results and which of them are running. */
export interface TestStatesOfRun {
    runPath: string;
    /** Absent when the run has no readable tests.json. */
    tests?: readonly GeneratedTest[];
    resultsByTestId: ReadonlyMap<string, ShownTestResult>;
    runningTestIds: ReadonlySet<string>;
}

/**
 * Lists the tests of the active run in VS Code's Testing view, grouped by their group (e.g. the test class), with their
 * last results from results.json. Opening another run replaces them. Its Run profile runs the selected tests through
 * the backend's `run-tests` command and shows their new results. Tells listeners, such as the timeline, the tests,
 * their results and which of them are running.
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

    /** Of tests.json and results.json when they were last shown, so a change already shown isn't shown again. */
    private shownFileVersions: string | undefined;

    /** The testId of each listed test by its item id, to find the tests a run request selects. */
    private readonly testIdByItemId = new Map<string, string>();

    /** The item of each listed test by its testId, to run tests that the timeline asks for. */
    private shownTestItemsByTestId = new Map<string, vscode.TestItem>();

    /** The listed tests (absent when tests.json is missing or can't be used) and their results, for listeners. */
    private shownTests: Omit<TestStatesOfRun, 'runningTestIds'> | undefined;

    /**
     * Set while the Run profile runs the tests `testIds` of the run in `runPath`; the profile run shows their results,
     * not the file watcher.
     */
    private profileRun: { runPath: string; testIds: ReadonlySet<string> } | undefined;

    private readonly runProfile: vscode.TestRunProfile;

    private readonly testStatesEmitter = new vscode.EventEmitter<TestStatesOfRun>();

    /** Fires when the tests of the shown run, their results or the running tests change. */
    readonly onDidChangeTestStates = this.testStatesEmitter.event;

    constructor(private readonly runTestsCommand: RunTestsCommandRunner) {
        this.runProfile = this.controller.createRunProfile(
            'Run',
            vscode.TestRunProfileKind.Run,
            (request, token) => this.runRequestedTests(request, token),
            true,
        );
    }

    /**
     * Runs the tests `testIds` of the run in `runPath` the way the Run profile does, so the Testing view shows them
     * running and their results. Does nothing if that run isn't the shown one.
     */
    async runTestsOfShownRun(runPath: string, testIds: readonly string[]): Promise<void> {
        if (this.shownRun?.run.path !== runPath) {
            return;
        }
        const items = testIds.flatMap((testId) => this.shownTestItemsByTestId.get(testId) ?? []);
        if (items.length === 0) {
            return;
        }
        await this.runRequestedTests(new vscode.TestRunRequest(items, undefined, this.runProfile));
    }

    isShowingTestsOf(run: OpenableRunNode): boolean {
        return this.shownRun?.run.path === run.path;
    }

    /** Reads tests.json and results.json again if the run in `runPath` is the shown one and either file changed. */
    async reloadTestsOfRun(runPath: string): Promise<void> {
        const shown = this.shownRun;
        if (shown?.run.path !== runPath || this.profileRun?.runPath === runPath) {
            return;
        }
        if ((await testsAndResultsFileVersions(runPath)) !== this.shownFileVersions) {
            await this.showTestsOfRun(shown.run, shown.trace);
        }
    }

    /**
     * Lists the tests of `run` with their results. With `profileRun`, the results of the tests it ran go on that test
     * run, instead of on a separate one for all results.
     */
    async showTestsOfRun(
        run: OpenableRunNode,
        trace: TraceLoad,
        profileRun?: { testRun: vscode.TestRun; testIds: readonly string[] },
    ): Promise<void> {
        const requestId = ++this.latestShowRequestId;
        // Reopening the run whose tests are running would replace the items marked as running with their old results;
        if (!profileRun && this.profileRun?.runPath === run.path && this.isShowingTestsOf(run)) {
            this.shownRun = { run, trace };
            this.fireTestStates();
            return;
        }
        // Taken before reading, so a write during the read counts as a change and is read again
        const fileVersions = await testsAndResultsFileVersions(run.path);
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
        this.shownFileVersions = fileVersions;
        this.testIdByItemId.clear();
        const testItemsById = new Map<string, vscode.TestItem>();
        this.shownTestItemsByTestId = testItemsById;
        this.shownTests = { runPath: run.path, resultsByTestId: new Map() };
        if (tests?.ok) {
            this.shownTests.tests = tests.tests.tests;
            if (results?.ok) {
                const allTestIds = tests.tests.tests.map((test) => test.testId);
                this.shownTests.resultsByTestId = shownResultsByTestId(results.results, allTestIds);
            }
        }
        this.fireTestStates();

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
        if (!results?.ok) {
            return;
        }
        if (profileRun) {
            const testIdsToShow = results.results.error
                ? [...testItemsById.keys()]
                : profileRun.testIds;
            const shownResults = shownResultsByTestId(results.results, [...testIdsToShow]);
            putResultsOnItems(profileRun.testRun, testItemsById, shownResults, testIdsToShow);
        } else {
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
        this.testStatesEmitter.dispose();
        this.controller.dispose();
    }

    private fireTestStates(): void {
        if (!this.shownTests) {
            return;
        }
        const runningTestIds =
            this.profileRun?.runPath === this.shownTests.runPath
                ? this.profileRun.testIds
                : new Set<string>();
        this.testStatesEmitter.fire({ ...this.shownTests, runningTestIds });
    }

    /**
     * The Run profile: runs the requested tests of the shown run with `run-tests` and shows their new results. `token`
     * is the profile's; a run the timeline starts has none and is stopped through its test run.
     */
    private async runRequestedTests(
        request: vscode.TestRunRequest,
        token?: vscode.CancellationToken,
    ): Promise<void> {
        const shown = this.shownRun;
        const requestedTests = this.requestedTests(request);
        if (!shown || requestedTests.length === 0) {
            void vscode.window.showInformationMessage('The selection holds no tests to run.');
            return;
        }

        // Reserved before anything is awaited, so a second click meanwhile can't start another run
        if (!this.runTestsCommand.reserveFor(shown.run)) {
            return;
        }
        const { run, trace } = shown;
        const stop = new vscode.CancellationTokenSource();
        let testRun: vscode.TestRun | undefined;
        let stopSubscriptions: (vscode.Disposable | undefined)[] = [];
        try {
            testRun = this.controller.createTestRun(request, run.name);

            stopSubscriptions = [token, testRun.token].map((t) =>
                t?.onCancellationRequested(() => stop.cancel()),
            );
            for (const { item } of requestedTests) {
                testRun.started(item);
            }
            const testIds = requestedTests.map((test) => test.testId);
            // Without --test the backend runs all tests
            const runsAllTests = request.include === undefined && !request.exclude?.length;

            this.profileRun = { runPath: run.path, testIds: new Set(testIds) };
            this.fireTestStates();
            const fileVersionsBeforeRun = await testsAndResultsFileVersions(run.path);
            const end = await this.runTestsCommand.runTests(
                run,
                runsAllTests ? [] : testIds,
                stop.token,
            );
            // After a failure the backend may not have written results.json, and its older results aren't results of
            // this run. A compile error is written there, as an error on each selected test.
            const backendWroteResults =
                end?.kind === 'exited' &&
                (end.exitCode === 0 ||
                    (await testsAndResultsFileVersions(run.path)) !== fileVersionsBeforeRun);
            if (backendWroteResults && this.isShowingTestsOf(run)) {
                await this.showTestsOfRun(run, trace, { testRun, testIds });
            }
        } finally {
            stopSubscriptions.forEach((subscription) => subscription?.dispose());
            stop.dispose();
            this.profileRun = undefined;
            this.runTestsCommand.release();
            this.fireTestStates();
            testRun?.end();
        }
        // Shows what a failed run still changed; after a successful one the files are already shown
        await this.reloadTestsOfRun(run.path);
    }

    /** The tests in the request's items and their children, without the excluded ones. Problem items are skipped. */
    private requestedTests(
        request: vscode.TestRunRequest,
    ): { item: vscode.TestItem; testId: string }[] {
        const excludedItemIds = new Set(request.exclude?.map((item) => item.id));
        const requestedTests: { item: vscode.TestItem; testId: string }[] = [];
        const collect = (item: vscode.TestItem) => {
            if (excludedItemIds.has(item.id)) {
                return;
            }
            const testId = this.testIdByItemId.get(item.id);
            if (testId === undefined) {
                item.children.forEach(collect);
            } else {
                requestedTests.push({ item, testId });
            }
        };
        if (request.include) {
            request.include.forEach(collect);
        } else {
            this.controller.items.forEach(collect);
        }
        return requestedTests;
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
        putResultsOnItems(testRun, testItemsById, shownResults, [...shownResults.keys()]);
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
                this.testIdByItemId.set(item.id, test.testId);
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

/** Puts the result of each test in `testIds` that has one on its item. */
function putResultsOnItems(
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
