import { testResultStatuses, type TestResults, type TestResultStatus } from '../model/results';
import type { GeneratedTests } from '../model/tests';
import {
    findFirstItemProblem,
    findRepeatedTestId,
    isNonEmptyString,
    isObject,
    type LoadFailure,
    parseVersionedJsonObject,
    readContractJson,
    readRequiredList,
} from './contractJsonChecks';

export type ResultsLoad = { ok: true; results: TestResults } | LoadFailure;

export function parseAndValidateResultsJson(text: string): ResultsLoad {
    const parsed = parseVersionedJsonObject(text, 'results.json');
    if (!parsed.ok) {
        return parsed;
    }
    const runError = parsed.data.error;
    if (runError !== undefined && !(isObject(runError) && isNonEmptyString(runError.message))) {
        return {
            ok: false,
            reason: '"error" in results.json is not an object with a non-empty "message"',
        };
    }
    const results = readRequiredList(parsed.data, 'results', 'results.json');
    if (!results.ok) {
        return results;
    }
    const resultsProblem = findFirstItemProblem(
        results.items,
        'Result',
        'results.json',
        resultProblem,
    );
    if (resultsProblem) {
        return { ok: false, reason: resultsProblem };
    }

    const repeatedTestId = findRepeatedTestId(results.items, 'Result', 'results.json');
    if (repeatedTestId) {
        return { ok: false, reason: repeatedTestId };
    }
    return { ok: true, results: parsed.data as unknown as TestResults };
}

export async function readResultsJson(path: string): Promise<ResultsLoad> {
    return readContractJson(path, 'results.json', parseAndValidateResultsJson);
}

/**
 * Checks that every result is of a test in tests.json. Returns an error for the first one that isn't, or `undefined`.
 */
export function resultsMismatchWithTests(
    results: TestResults,
    tests: GeneratedTests,
): string | undefined {
    const testIds = new Set(tests.tests.map((test) => test.testId));
    const strayResult = results.results.find((result) => !testIds.has(result.testId));
    if (strayResult) {
        return `results.json has a result for test "${strayResult.testId}", which tests.json doesn't list`;
    }
    return undefined;
}

/** What is wrong with one result, or `undefined` if nothing the extension relies on. */
function resultProblem(result: unknown): string | undefined {
    if (!isObject(result)) {
        return 'not a JSON object';
    }
    if (!isNonEmptyString(result.testId)) {
        return '"testId" is missing or not a non-empty string';
    }
    if (!testResultStatuses.includes(result.status as TestResultStatus)) {
        return `"status" is ${JSON.stringify(result.status)}, not one of ${testResultStatuses.join(', ')}`;
    }
    if (
        result.durationMs !== undefined &&
        !(typeof result.durationMs === 'number' && result.durationMs >= 0)
    ) {
        return '"durationMs" is not a number of milliseconds';
    }
    for (const key of ['message', 'stackTrace'] as const) {
        if (result[key] !== undefined && typeof result[key] !== 'string') {
            return `"${key}" is not a string`;
        }
    }
    return undefined;
}
