import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contractFileNames } from '../src/model/constants';
import { parseAndValidateTraceJson, type TraceLoad } from '../src/runs/traceJsonLoader';
import { examplesDir } from './helpers/schemaValidation';

const reasonOf = (load: TraceLoad) => (load.ok ? '' : load.reason);

const value = { kind: 'primitive', type: 'int', value: 1 };
const finishedCall = (callIndex: number, extra: Record<string, unknown> = {}) => ({
    callIndex,
    target: 0,
    entry: { '0': value },
    exit: { '0': value },
    outcome: { kind: 'returned' },
    ...extra,
});
const traceText = (calls: unknown[], threads?: unknown) =>
    JSON.stringify({ schemaVersion: 1, threads, calls });
const mainThread = { threadId: 0, nativeId: '1', name: 'main' };

describe('parseAndValidateTraceJson', () => {
    it.each(['divider', 'objects', 'account'])('reads the contract example %s', (example) => {
        const text = readFileSync(join(examplesDir, example, contractFileNames.trace), 'utf8');
        expect(reasonOf(parseAndValidateTraceJson(text))).toBe('');
    });

    it.each([
        ['a trace without calls', []],
        [
            'a thrown call',
            [
                finishedCall(0, {
                    outcome: { kind: 'threw', exception: 'java.lang.ArithmeticException' },
                }),
            ],
        ],
        [
            'an unfinished call',
            [
                {
                    callIndex: 0,
                    target: 0,
                    entry: { '0': { kind: 'null', type: 'java.lang.String' } },
                    exit: null,
                },
            ],
        ],
        ['a call without exit or outcome', [{ callIndex: 0, target: 0, entry: {} }]],
    ])('reads %s', (_name, calls) => {
        expect(reasonOf(parseAndValidateTraceJson(traceText(calls)))).toBe('');
    });

    it.each([
        ['no calls', '{"schemaVersion": 1}', 'trace.json is missing the required key "calls"'],
        [
            'calls that are not a list',
            '{"schemaVersion": 1, "calls": {}}',
            '"calls" in trace.json has the wrong shape',
        ],
    ])('rejects %s', (_name, text, reason) => {
        expect(reasonOf(parseAndValidateTraceJson(text))).toBe(reason);
    });

    it.each([
        [
            'a call that is not an object',
            [finishedCall(0), 5],
            'Call 1 in trace.json: not a JSON object',
        ],
        [
            'a gap in callIndex',
            [finishedCall(0), finishedCall(2)],
            'Call 1 in trace.json: callIndex is 2, expected 1 (calls are numbered 0, 1, 2, … in order)',
        ],
        [
            'a missing target',
            [{ callIndex: 0, entry: {} }],
            'Call 0 in trace.json: missing the required key "target"',
        ],
        [
            'a target that is not an id',
            [finishedCall(0, { target: '0' })],
            'Call 0 in trace.json: "target" is "0", expected a targetId (0, 1, 2, …)',
        ],
        [
            'a missing entry',
            [{ callIndex: 0, target: 0 }],
            'Call 0 in trace.json: missing the required key "entry"',
        ],
        [
            'an entry that is a list',
            [{ callIndex: 0, target: 0, entry: [] }],
            'Call 0 in trace.json: "entry" is not a JSON object',
        ],
        [
            'a value without a type',
            [finishedCall(0, { exit: { '0': { kind: 'primitive', value: 1 } } })],
            'Call 0 in trace.json: "exit" has a value with the wrong shape under "0"',
        ],
        [
            'a value of unknown kind',
            [finishedCall(0, { entry: { '3': { kind: 'map', type: 'java.util.Map' } } })],
            'Call 0 in trace.json: "entry" has a value of unknown kind "map" under "3"',
        ],
        [
            'a thrown outcome without the exception',
            [finishedCall(0, { outcome: { kind: 'threw' } })],
            'Call 0 in trace.json: "outcome" has the wrong shape',
        ],
        [
            'a thread on a call when the file lists no threads',
            [finishedCall(0, { thread: 0 })],
            'Call 0 in trace.json: has "thread", but trace.json has no "threads"',
        ],
    ])('rejects %s', (_name, calls, reason) => {
        expect(reasonOf(parseAndValidateTraceJson(traceText(calls)))).toBe(reason);
    });

    it.each([
        [
            'threads that are not a list',
            {},
            [finishedCall(0)],
            '"threads" in trace.json has the wrong shape',
        ],
        [
            'a threadId that is not its position',
            [{ threadId: 1, nativeId: '1' }],
            [finishedCall(0, { thread: 0 })],
            'Thread 0 in trace.json: threadId is 1, expected 0 (threads are numbered 0, 1, 2, … in order)',
        ],
        [
            'a numeric native id',
            [{ threadId: 0, nativeId: 1 }],
            [finishedCall(0, { thread: 0 })],
            'Thread 0 in trace.json: "nativeId" is missing or not a non-empty string',
        ],
        [
            'a call without a thread when the file lists threads',
            [mainThread],
            [finishedCall(0, { thread: 0 }), finishedCall(1)],
            'Call 1 in trace.json: missing "thread"; trace.json has "threads", so every call needs one',
        ],
        [
            'a thread that is not listed',
            [mainThread],
            [finishedCall(0, { thread: 1 })],
            'Call 0 in trace.json: "thread" is 1, which is not a threadId in "threads"',
        ],
    ])('rejects %s', (_name, threads, calls, reason) => {
        expect(reasonOf(parseAndValidateTraceJson(traceText(calls, threads)))).toBe(reason);
    });
});
