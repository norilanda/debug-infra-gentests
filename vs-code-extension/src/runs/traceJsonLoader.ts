import { readFile } from 'node:fs/promises';
import type { Trace, ValueKind } from '../model/trace';
import { isNonEmptyString, isObject, parseVersionedJsonObject } from './contractJsonChecks';

export type TraceLoad = { ok: true; trace: Trace } | { ok: false; reason: string };

const valueKinds: ReadonlySet<string> = new Set<ValueKind>([
    'primitive',
    'string',
    'null',
    'object',
    'array',
    'text',
    'ref',
    'cycle',
    'truncated',
    'skipped',
]);

export function parseAndValidateTraceJson(text: string): TraceLoad {
    const parsed = parseVersionedJsonObject(text, 'trace.json');
    if (!parsed.ok) {
        return parsed;
    }
    const calls = parsed.data.calls;
    if (calls === undefined) {
        return { ok: false, reason: 'trace.json is missing the required key "calls"' };
    }
    if (!Array.isArray(calls)) {
        return { ok: false, reason: '"calls" in trace.json has the wrong shape' };
    }

    const threads = parsed.data.threads;
    let threadCount: number | undefined;
    if (threads !== undefined) {
        if (!Array.isArray(threads)) {
            return { ok: false, reason: '"threads" in trace.json has the wrong shape' };
        }
        for (let i = 0; i < threads.length; i++) {
            const problem = threadProblem(threads[i], i);
            if (problem) {
                return { ok: false, reason: `Thread ${i} in trace.json: ${problem}` };
            }
        }
        threadCount = threads.length;
    }

    for (let i = 0; i < calls.length; i++) {
        const problem = callProblem(calls[i], i, threadCount);
        if (problem) {
            return { ok: false, reason: `Call ${i} in trace.json: ${problem}` };
        }
    }
    return { ok: true, trace: parsed.data as unknown as Trace };
}

export async function readTraceJson(path: string): Promise<TraceLoad> {
    let text: string;
    try {
        text = await readFile(path, 'utf8');
    } catch (e) {
        return { ok: false, reason: `Cannot read trace.json: ${(e as Error).message}` };
    }
    return parseAndValidateTraceJson(text);
}

/** What is wrong with the thread at position `index`, or `undefined` if nothing the extension relies on. */
function threadProblem(thread: unknown, index: number): string | undefined {
    if (!isObject(thread)) {
        return 'not a JSON object';
    }
    if (thread.threadId !== index) {
        return `threadId is ${JSON.stringify(thread.threadId)}, expected ${index} (threads are numbered 0, 1, 2, … in order)`;
    }
    if (!isNonEmptyString(thread.nativeId)) {
        return '"nativeId" is missing or not a non-empty string';
    }
    if (thread.name !== undefined && thread.name !== null && typeof thread.name !== 'string') {
        return '"name" has the wrong shape';
    }
    return undefined;
}

/**
 * What is wrong with the call at position `index`, or `undefined` if nothing the extension relies on.
 * `threadCount` is the length of `threads`, or `undefined` when the file has no `threads`.
 * Whether `target` is listed in run.json can't be told from this file alone.
 */
function callProblem(
    call: unknown,
    index: number,
    threadCount: number | undefined,
): string | undefined {
    if (!isObject(call)) {
        return 'not a JSON object';
    }
    if (call.callIndex !== index) {
        return `callIndex is ${JSON.stringify(call.callIndex)}, expected ${index} (calls are numbered 0, 1, 2, … in order)`;
    }
    if (call.target === undefined) {
        return 'missing the required key "target"';
    }
    if (!isNonNegativeInteger(call.target)) {
        return `"target" is ${JSON.stringify(call.target)}, expected a targetId (0, 1, 2, …)`;
    }
    if (threadCount === undefined) {
        if (call.thread !== undefined) {
            return 'has "thread", but trace.json has no "threads"';
        }
    } else if (call.thread === undefined) {
        return 'missing "thread"; trace.json has "threads", so every call needs one';
    } else if (!isNonNegativeInteger(call.thread) || call.thread >= threadCount) {
        return `"thread" is ${JSON.stringify(call.thread)}, which is not a threadId in "threads"`;
    }
    if (call.entry === undefined) {
        return 'missing the required key "entry"';
    }
    const entryProblem = snapshotProblem(call.entry);
    if (entryProblem) {
        return `"entry" ${entryProblem}`;
    }
    if (call.exit !== undefined && call.exit !== null) {
        const exitProblem = snapshotProblem(call.exit);
        if (exitProblem) {
            return `"exit" ${exitProblem}`;
        }
    }
    if (call.outcome !== undefined && !isOutcome(call.outcome)) {
        return '"outcome" has the wrong shape';
    }
    return undefined;
}

function snapshotProblem(snapshot: unknown): string | undefined {
    if (!isObject(snapshot)) {
        return 'is not a JSON object';
    }
    // Correct entries: `"0": { "kind": "primitive", "type": "int", "value": 5 }`,
    // `"1": { "kind": "null", "type": "java.lang.String" }`.
    // Wrong: `"0": 5` (not an object), `"0": { "kind": "primitive" }` (no type),
    // `"0": { "kind": "blob", "type": "int" }` (unknown kind).
    for (const [captureId, value] of Object.entries(snapshot)) {
        if (!isObject(value) || !isNonEmptyString(value.type)) {
            return `has a value with the wrong shape under "${captureId}"`;
        }
        if (typeof value.kind !== 'string' || !valueKinds.has(value.kind)) {
            return `has a value of unknown kind ${JSON.stringify(value.kind)} under "${captureId}"`;
        }
    }
    return undefined;
}

function isNonNegativeInteger(value: unknown): value is number {
    return Number.isInteger(value) && (value as number) >= 0;
}

function isOutcome(outcome: unknown): boolean {
    return (
        isObject(outcome) &&
        (outcome.kind === 'returned' ||
            (outcome.kind === 'threw' && isNonEmptyString(outcome.exception)))
    );
}
