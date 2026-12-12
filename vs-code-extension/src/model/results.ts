export const testResultStatuses = ['passed', 'failed', 'error', 'timeout', 'skipped'] as const;

export type TestResultStatus = (typeof testResultStatuses)[number];

/** The last result of one test in `results.json`. */
export interface TestResult {
    testId: string;
    status: TestResultStatus;
    durationMs?: number;
    message?: string;
    stackTrace?: string;
}

/** Contents of `results.json`. */
export interface TestResults {
    schemaVersion: number;
    /** Set when the last execution failed as a whole, e.g. the full run's tests didn't compile. */
    error?: { message: string };
    results: TestResult[];
}

/** How a result is shown in the Testing view, which knows only these four states. */
export type ShownTestState = 'passed' | 'failed' | 'errored' | 'skipped';

export interface ShownTestResult {
    state: ShownTestState;
    durationMs?: number;
    messageText?: string;
}

/** What the Testing view shows for each test that has a result, by `testId`. */
export function shownResultsByTestId(
    results: TestResults,
    testIds: string[],
): Map<string, ShownTestResult> {
    const shownResults = new Map<string, ShownTestResult>();
    if (results.error) {
        const runError: ShownTestResult = { state: 'errored', messageText: results.error.message };
        for (const testId of testIds) {
            shownResults.set(testId, runError);
        }
        return shownResults;
    }
    for (const result of results.results) {
        shownResults.set(result.testId, shownTestResult(result));
    }
    return shownResults;
}

const shownStateByStatus: Record<TestResultStatus, ShownTestState> = {
    passed: 'passed',
    failed: 'failed',
    error: 'errored',
    timeout: 'failed',
    skipped: 'skipped',
};

const defaultMessageByStatus: Record<TestResultStatus, string | undefined> = {
    passed: undefined,
    failed: 'The test failed',
    error: 'The test could not run',
    timeout: 'The test timed out',
    skipped: undefined,
};

function shownTestResult(result: TestResult): ShownTestResult {
    const shown: ShownTestResult = { state: shownStateByStatus[result.status] };
    if (result.durationMs !== undefined) {
        shown.durationMs = result.durationMs;
    }
    const defaultMessage = defaultMessageByStatus[result.status];
    if (defaultMessage !== undefined) {
        shown.messageText = messageWithStackTrace(
            result.message || defaultMessage,
            result.stackTrace,
        );
    }
    return shown;
}

function messageWithStackTrace(message: string, stackTrace: string | undefined): string {
    if (!stackTrace) {
        return message;
    }

    return stackTrace.startsWith(message) ? stackTrace : `${message}\n\n${stackTrace}`;
}
