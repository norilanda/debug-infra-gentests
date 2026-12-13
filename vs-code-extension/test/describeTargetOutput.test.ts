import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAndValidateDescribeTargetOutput } from '../src/recording/describeTargetOutput';

const examplesDir = join(__dirname, '../contract/examples/describe-target');
const example = (name: string) => readFileSync(join(examplesDir, name), 'utf8');

const description = {
    schemaVersion: 1,
    signature: 'com.example.Calculator.add(int,int)',
    displayName: 'Calculator.add(int, int)',
    location: { file: '/src/com/example/Calculator.java', line: 4 },
    capturable: [{ captureKey: '0:int', kind: 'argument', name: 'a', type: 'int' }],
};

function failureReason(output: unknown, exitCode: number): string | undefined {
    const outcome = parseAndValidateDescribeTargetOutput(JSON.stringify(output), exitCode);
    return outcome.kind === 'backendFailure' ? outcome.reason : undefined;
}

describe('parseAndValidateDescribeTargetOutput', () => {
    it('reads the contract example description', () => {
        const outcome = parseAndValidateDescribeTargetOutput(example('account-withdraw.json'), 0);
        expect(outcome.kind).toBe('description');
        if (outcome.kind === 'description') {
            expect(outcome.description.signature).toBe('com.example.Account.withdraw(int)');
            expect(outcome.description.capturable).toHaveLength(5);
        }
    });

    it('reads the options the backend proposes for a new configuration and its notes', () => {
        const outcome = parseAndValidateDescribeTargetOutput(
            example('calculator-add-new-configuration.json'),
            0,
        );
        expect(outcome.kind === 'description' && outcome.description).toMatchObject({
            suggestedOptions: { source: 'src/main/java' },
            suggestedOptionsNotes: [expect.stringContaining('No jar')],
        });
    });

    it.each(['error-no-target.json', 'error-unresolved.json', 'error-unsupported.json'])(
        'reads the contract example %s as an error for the user',
        (name) => {
            const outcome = parseAndValidateDescribeTargetOutput(example(name), 1);
            expect(outcome.kind).toBe('error');
        },
    );

    it('treats a document with error as an error document, whatever other keys it has', () => {
        const outcome = parseAndValidateDescribeTargetOutput(
            JSON.stringify({ ...description, error: { kind: 'noTarget', message: 'm' } }),
            1,
        );
        expect(outcome).toEqual({ kind: 'error', error: { kind: 'noTarget', message: 'm' } });
    });

    it('is a backend failure when the exit code does not match the document', () => {
        expect(failureReason(description, 1)).toBe(
            'describe-target printed a target description but ended with exit code 1',
        );
        expect(
            failureReason({ schemaVersion: 1, error: { kind: 'noTarget', message: 'm' } }, 0),
        ).toBe('describe-target printed an error document but ended with exit code 0');
    });

    it('is a backend failure for any other exit code, whatever it printed', () => {
        expect(failureReason(description, 2)).toBe('describe-target ended with exit code 2');
    });

    it('refuses a newer schemaVersion without calling it a run', () => {
        expect(failureReason({ ...description, schemaVersion: 2 }, 0)).toBe(
            'The describe-target output was written by a newer backend (schemaVersion 2); update the extension',
        );
    });

    it('names a missing required key', () => {
        const withoutLocation: Partial<typeof description> = { ...description };
        delete withoutLocation.location;
        expect(failureReason(withoutLocation, 0)).toBe(
            'describe-target output is missing the required key "location"',
        );
    });

    it.each([
        ['location', { ...description, location: { file: '/a.java', line: 0 } }],
        [
            'capturable',
            {
                ...description,
                capturable: [{ captureKey: 'f', kind: 'field', name: 'f', type: 'int' }],
            },
        ],
        ['typeNames', { ...description, typeNames: { 'java.lang.String': '' } }],
        ['suggestedOptions', { ...description, suggestedOptions: 'src' }],
        ['suggestedOptionsNotes', { ...description, suggestedOptionsNotes: [''] }],
        ['error', { schemaVersion: 1, error: { kind: 'crashed', message: 'm' } }],
    ])('refuses a wrong shape of %s', (key, output) => {
        const exitCode = 'error' in output ? 1 : 0;
        expect(failureReason(output, exitCode)).toBe(
            `"${key}" in describe-target output has the wrong shape`,
        );
    });

    it('refuses a captureKey used twice', () => {
        const value = description.capturable[0];
        expect(failureReason({ ...description, capturable: [value, value] }, 0)).toBe(
            'captureKey "0:int" appears twice in describe-target output',
        );
    });
});
