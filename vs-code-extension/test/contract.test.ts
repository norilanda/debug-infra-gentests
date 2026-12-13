import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    errorsOf,
    examplesDir,
    files,
    readJson,
    type ContractFile,
} from './helpers/schemaValidation';

type Example = {
    run: {
        targets: { targetId: number; signature: string; captured: { captureId: number }[] }[];
        counts?: { calls?: number; tests?: number };
    };
    trace: {
        threads?: { threadId: number }[];
        calls: {
            callIndex: number;
            target: number;
            thread?: number;
            entry: object;
            exit?: object | null;
        }[];
    };
    tests: { tests: { testId: string; callIndices: number[] }[] };
    results: { results: { testId: string }[] };
    request: { targets: { signature: string }[] };
};

const describeTargetExamplesFolder = 'describe-target';
// Excluded by name, not by a missing run.json, so a run example without one still fails.
const examples = readdirSync(examplesDir).filter((name) => name !== describeTargetExamplesFolder);

describe.each(examples)('example %s', (example) => {
    const data = Object.fromEntries(
        files.map((file) => [file, readJson(join(examplesDir, example, `${file}.json`))]),
    ) as Example;

    it.each(files)('%s.json matches its schema', (file) => {
        expect(errorsOf(file, data[file])).toBe('');
    });

    // Rules that span files, which JSON Schema can't express.
    it('follows the cross-file rules', () => {
        data.run.targets.forEach((target, i) => {
            expect(target.targetId).toBe(i);
            const ids = target.captured.map((c) => c.captureId);
            expect(new Set(ids).size).toBe(ids.length);
        });
        const threadCount = data.trace.threads?.length;
        data.trace.threads?.forEach((thread, i) => expect(thread.threadId).toBe(i));

        data.trace.calls.forEach((call, i) => {
            expect(call.callIndex).toBe(i);
            const target = data.run.targets[call.target];
            expect(target).toBeDefined();
            // Snapshot keys are read against the call's own target.
            const captureIds = new Set(target.captured.map((c) => String(c.captureId)));
            for (const snapshot of [call.entry, call.exit ?? {}]) {
                expect(Object.keys(snapshot).filter((id) => !captureIds.has(id))).toEqual([]);
            }
            // Every call has a thread when the file lists threads, and none has one otherwise.
            if (threadCount === undefined) {
                expect(call.thread).toBeUndefined();
            } else {
                expect(call.thread).toBeLessThan(threadCount);
            }
        });

        const covered = data.tests.tests.flatMap((t) => t.callIndices);
        expect(new Set(covered).size).toBe(covered.length);
        expect(covered.every((i) => i < data.trace.calls.length)).toBe(true);

        const testIds = new Set(data.tests.tests.map((t) => t.testId));
        expect(testIds.size).toBe(data.tests.tests.length);
        expect(data.results.results.every((r) => testIds.has(r.testId))).toBe(true);

        expect(data.run.counts?.calls ?? data.trace.calls.length).toBe(data.trace.calls.length);
        expect(data.run.counts?.tests ?? data.tests.tests.length).toBe(data.tests.tests.length);

        expect(data.run.targets.map((t) => t.signature)).toEqual(
            data.request.targets.map((t) => t.signature),
        );
    });
});

describe('schemas reject', () => {
    const divider = (file: ContractFile) =>
        structuredClone(readJson(join(examplesDir, 'divider', `${file}.json`))) as Record<
            string,
            unknown
        >;

    it('a newer schemaVersion', () => {
        expect(errorsOf('run', { ...divider('run'), schemaVersion: 2 })).not.toBe('');
    });

    it('an empty display name for a type', () => {
        expect(errorsOf('run', { ...divider('run'), typeNames: { 'System.Int32': '' } })).not.toBe(
            '',
        );
    });

    it('a captured identifier that is neither an argument nor a field', () => {
        const run = divider('run');
        run.targets = [
            {
                targetId: 0,
                signature: 'T.m(int)',
                captured: [{ captureId: 0, kind: 'local', name: 'x', type: 'int' }],
            },
        ];
        expect(errorsOf('run', run)).not.toBe('');
    });

    it('a run without targets', () => {
        expect(errorsOf('run', { ...divider('run'), targets: [] })).not.toBe('');
    });

    it('a call without a target', () => {
        const trace = { schemaVersion: 1, calls: [{ callIndex: 0, entry: {} }] };
        expect(errorsOf('trace', trace)).not.toBe('');
    });

    it('an unknown value kind', () => {
        const trace = {
            schemaVersion: 1,
            calls: [{ callIndex: 0, target: 0, entry: { '0': { kind: 'blob', type: 'int' } } }],
        };
        expect(errorsOf('trace', trace)).not.toBe('');
    });

    it('an array without elements', () => {
        const trace = {
            schemaVersion: 1,
            calls: [
                {
                    callIndex: 0,
                    target: 0,
                    entry: { '0': { kind: 'array', type: 'int[]', length: 3 } },
                },
            ],
        };
        expect(errorsOf('trace', trace)).not.toBe('');
    });

    it('a non-numeric captureId key', () => {
        const value = { kind: 'primitive', type: 'int', value: 1 };
        const trace = {
            schemaVersion: 1,
            calls: [{ callIndex: 0, target: 0, entry: { a: value } }],
        };
        expect(errorsOf('trace', trace)).not.toBe('');
    });

    it('a thrown outcome without the exception', () => {
        const trace = {
            schemaVersion: 1,
            calls: [{ callIndex: 0, target: 0, entry: {}, outcome: { kind: 'threw' } }],
        };
        expect(errorsOf('trace', trace)).not.toBe('');
    });

    it('a numeric native thread id', () => {
        const trace = {
            schemaVersion: 1,
            threads: [{ threadId: 0, nativeId: 1 }],
            calls: [{ callIndex: 0, target: 0, thread: 0, entry: {} }],
        };
        expect(errorsOf('trace', trace)).not.toBe('');
    });

    it('a thread without its native id', () => {
        const trace = {
            schemaVersion: 1,
            threads: [{ threadId: 0, name: 'main' }],
            calls: [{ callIndex: 0, target: 0, thread: 0, entry: {} }],
        };
        expect(errorsOf('trace', trace)).not.toBe('');
    });

    it('a test listing the same call twice', () => {
        const tests = { schemaVersion: 1, tests: [{ testId: 'T#a', callIndices: [1, 1] }] };
        expect(errorsOf('tests', tests)).not.toBe('');
    });

    it('a test location without its file', () => {
        const tests = {
            schemaVersion: 1,
            tests: [{ testId: 'T#a', location: { line: 3 }, callIndices: [] }],
        };
        expect(errorsOf('tests', tests)).not.toBe('');
    });

    it('a test location at line 0', () => {
        const tests = {
            schemaVersion: 1,
            tests: [{ testId: 'T#a', location: { file: 'T.java', line: 0 }, callIndices: [] }],
        };
        expect(errorsOf('tests', tests)).not.toBe('');
    });

    it('an empty test name', () => {
        const tests = { schemaVersion: 1, tests: [{ testId: 'T#a', name: '', callIndices: [] }] };
        expect(errorsOf('tests', tests)).not.toBe('');
    });

    it('a request without targets', () => {
        expect(errorsOf('request', { ...divider('request'), targets: [] })).not.toBe('');
    });

    it('a request without baseDir', () => {
        const request = divider('request');
        delete request.baseDir;
        expect(errorsOf('request', request)).not.toBe('');
    });

    it('a request target capturing the same value twice', () => {
        const request = divider('request');
        request.targets = [{ signature: 'T.m(int)', capture: ['arg:0', 'arg:0'] }];
        expect(errorsOf('request', request)).not.toBe('');
    });

    it('an unknown result status', () => {
        const results = divider('results');
        results.results = [{ testId: 'T#a', status: 'flaky' }];
        expect(errorsOf('results', results)).not.toBe('');
    });
});

describe('describe-target', () => {
    const describeTargetDir = join(examplesDir, describeTargetExamplesFolder);
    const readDescribeTargetExample = (name: string) =>
        structuredClone(readJson(join(describeTargetDir, name))) as Record<string, unknown>;
    const withdrawTargetDescription = () =>
        readDescribeTargetExample('account-withdraw.json') as {
            capturable: Record<string, unknown>[];
        } & Record<string, unknown>;

    it.each(readdirSync(describeTargetDir))('example %s matches its schema', (name) => {
        expect(errorsOf('describe-target', readDescribeTargetExample(name))).toBe('');
    });

    it('example has unique captureKeys', () => {
        const keys = withdrawTargetDescription().capturable.map((c) => c.captureKey);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it('reads a document with error as an error document', () => {
        const both = { ...withdrawTargetDescription(), error: { kind: 'noTarget', message: 'm' } };
        expect(errorsOf('describe-target', both)).toBe('');
        const badError = { ...withdrawTargetDescription(), error: { kind: 'noTarget' } };
        expect(errorsOf('describe-target', badError)).not.toBe('');
    });

    it('rejects an unknown error kind', () => {
        const error = { schemaVersion: 1, error: { kind: 'crashed', message: 'm' } };
        expect(errorsOf('describe-target', error)).not.toBe('');
    });

    it('rejects a newer schemaVersion', () => {
        expect(
            errorsOf('describe-target', { ...withdrawTargetDescription(), schemaVersion: 2 }),
        ).not.toBe('');
    });

    it('rejects a field without static', () => {
        const description = withdrawTargetDescription();
        delete description.capturable[1].static;
        expect(errorsOf('describe-target', description)).not.toBe('');
    });

    it('rejects a location at line 0', () => {
        const description = withdrawTargetDescription();
        description.location = { file: '/a/Account.java', line: 0 };
        expect(errorsOf('describe-target', description)).not.toBe('');
    });
});
