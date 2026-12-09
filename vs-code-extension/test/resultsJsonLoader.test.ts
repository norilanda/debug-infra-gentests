import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contractFileNames } from '../src/model/constants';
import type { TestResults } from '../src/model/results';
import {
    parseAndValidateResultsJson,
    resultsMismatchWithTests,
    type ResultsLoad,
} from '../src/runs/resultsJsonLoader';
import { examplesDir } from './helpers/schemaValidation';

const reasonOf = (load: ResultsLoad) => (load.ok ? '' : load.reason);
const resultsText = (results: unknown[], extra: Record<string, unknown> = {}) =>
    JSON.stringify({ schemaVersion: 1, results, ...extra });

describe('parseAndValidateResultsJson', () => {
    it.each(['divider', 'objects', 'account'])('reads the contract example %s', (example) => {
        const text = readFileSync(join(examplesDir, example, contractFileNames.results), 'utf8');
        expect(reasonOf(parseAndValidateResultsJson(text))).toBe('');
    });

    it('reads a zero duration and an empty message', () => {
        const text = resultsText([
            { testId: 'T#a', status: 'failed', durationMs: 0, message: '', stackTrace: 'at T' },
        ]);
        expect(reasonOf(parseAndValidateResultsJson(text))).toBe('');
    });

    it.each([
        [
            'an error without a message',
            resultsText([], { error: {} }),
            '"error" in results.json is not an object with a non-empty "message"',
        ],
        [
            'a result without a testId',
            resultsText([{ status: 'passed' }]),
            'Result 0 in results.json: "testId" is missing or not a non-empty string',
        ],
        [
            'an unknown status',
            resultsText([{ testId: 'T#a', status: 'ok' }]),
            'Result 0 in results.json: "status" is "ok", not one of passed, failed, error, timeout, skipped',
        ],
        [
            'a negative duration',
            resultsText([{ testId: 'T#a', status: 'passed', durationMs: -1 }]),
            'Result 0 in results.json: "durationMs" is not a number of milliseconds',
        ],
        [
            'a stack trace that is not a string',
            resultsText([{ testId: 'T#a', status: 'failed', stackTrace: ['at T'] }]),
            'Result 0 in results.json: "stackTrace" is not a string',
        ],
        [
            'two results of one test',
            resultsText([
                { testId: 'T#a', status: 'passed' },
                { testId: 'T#a', status: 'failed' },
            ]),
            'Result 1 in results.json: testId "T#a" appears twice',
        ],
    ])('rejects %s', (_name, text, reason) => {
        expect(reasonOf(parseAndValidateResultsJson(text))).toBe(reason);
    });
});

describe('resultsMismatchWithTests', () => {
    const tests = { schemaVersion: 1, tests: [{ testId: 'T#a', callIndices: [0] }] };
    const resultsFor = (...testIds: string[]): TestResults => ({
        schemaVersion: 1,
        results: testIds.map((testId) => ({ testId, status: 'passed' })),
    });

    it('accepts results of listed tests', () => {
        expect(resultsMismatchWithTests(resultsFor('T#a'), tests)).toBeUndefined();
    });

    it('names a result of a test that tests.json does not list', () => {
        expect(resultsMismatchWithTests(resultsFor('T#a', 'T#b'), tests)).toBe(
            'results.json has a result for test "T#b", which tests.json doesn\'t list',
        );
    });
});
