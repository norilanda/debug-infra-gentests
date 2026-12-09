import type { Trace, ValueKind } from '../model/trace';
import {
    findFirstItemProblem,
    isNonEmptyString,
    isObject,
    type LoadFailure,
    parseVersionedJsonObject,
    readContractJson,
    readRequiredList,
} from './contractJsonChecks';

export type TraceLoad = { ok: true; trace: Trace } | LoadFailure;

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
    const calls = readRequiredList(parsed.data, 'calls', 'trace.json');
    if (!calls.ok) {
        return calls;
    }

    const threads = parsed.data.threads;
    let threadCount: number | undefined;
    if (threads !== undefined) {
        if (!Array.isArray(threads)) {
            return { ok: false, reason: '"threads" in trace.json has the wrong shape' };
        }
        const threadsProblem = findFirstItemProblem(threads, 'Thread', 'trace.json', threadProblem);
        if (threadsProblem) {
            return { ok: false, reason: threadsProblem };
        }
        threadCount = threads.length;
    }

    const callsProblem = findFirstItemProblem(calls.items, 'Call', 'trace.json', (call, i) =>
        callProblem(call, i, threadCount),
    );
    if (callsProblem) {
        return { ok: false, reason: callsProblem };
    }
    return { ok: true, trace: parsed.data as unknown as Trace };
}

export async function readTraceJson(path: string): Promise<TraceLoad> {
    return readContractJson(path, 'trace.json', parseAndValidateTraceJson);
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
