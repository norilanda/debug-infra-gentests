import { describe, expect, it } from 'vitest';
import { shownResultsByTestId, type TestResult, type TestResults } from '../src/model/results';

const resultsOf = (results: TestResult[], error?: string): TestResults => ({
    schemaVersion: 1,
    results,
    ...(error === undefined ? {} : { error: { message: error } }),
});

describe('shownResultsByTestId', () => {
    it.each([
        ['passed', 'passed'],
        ['failed', 'failed'],
        ['error', 'errored'],
        ['timeout', 'failed'],
        ['skipped', 'skipped'],
    ] as const)('shows %s as %s', (status, state) => {
        const shown = shownResultsByTestId(resultsOf([{ testId: 'T#a', status }]), ['T#a']);
        expect(shown.get('T#a')?.state).toBe(state);
    });

    it('keeps the duration and gives passed and skipped tests no message', () => {
        const shown = shownResultsByTestId(
            resultsOf([
                { testId: 'T#a', status: 'passed', durationMs: 4, message: 'ignored' },
                { testId: 'T#b', status: 'skipped' },
            ]),
            ['T#a', 'T#b'],
        );
        expect(shown.get('T#a')).toEqual({ state: 'passed', durationMs: 4 });
        expect(shown.get('T#b')).toEqual({ state: 'skipped' });
    });

    it('shows a stack trace that starts with the message without repeating the message', () => {
        const stackTrace =
            'java.lang.ArithmeticException: / by zero\n\tat Divider.divide(Divider.java:7)';
        const shown = shownResultsByTestId(
            resultsOf([
                {
                    testId: 'T#a',
                    status: 'failed',
                    message: 'java.lang.ArithmeticException: / by zero',
                    stackTrace,
                },
            ]),
            ['T#a'],
        );
        expect(shown.get('T#a')?.messageText).toBe(stackTrace);
    });

    it('puts the message above a stack trace that does not start with it', () => {
        const shown = shownResultsByTestId(
            resultsOf([
                {
                    testId: 'T#a',
                    status: 'error',
                    message: 'Setup threw',
                    stackTrace: 'at T.setUp',
                },
            ]),
            ['T#a'],
        );
        expect(shown.get('T#a')?.messageText).toBe('Setup threw\n\nat T.setUp');
    });

    it('gives a failure without a message a default one', () => {
        const shown = shownResultsByTestId(resultsOf([{ testId: 'T#a', status: 'timeout' }]), [
            'T#a',
        ]);
        expect(shown.get('T#a')?.messageText).toBe('The test timed out');
    });

    it('lists only tests that have a result', () => {
        const shown = shownResultsByTestId(resultsOf([{ testId: 'T#a', status: 'passed' }]), [
            'T#a',
            'T#b',
        ]);
        expect([...shown.keys()]).toEqual(['T#a']);
    });

    it('shows a run-level error on every test instead of the old results', () => {
        const shown = shownResultsByTestId(
            resultsOf([{ testId: 'T#a', status: 'passed' }], 'Generated tests did not compile'),
            ['T#a', 'T#b'],
        );
        const runError = { state: 'errored', messageText: 'Generated tests did not compile' };
        expect(shown.get('T#a')).toEqual(runError);
        expect(shown.get('T#b')).toEqual(runError);
    });
});
