/** Identifies an object, array or text value within one snapshot, so `ref` and `cycle` values can point to it. */
export type ObjectId = number;

export type Value =
    | { kind: 'primitive'; type: string; value: number | boolean | string }
    | { kind: 'string'; type: string; value: string }
    | { kind: 'null'; type: string }
    | { kind: 'object'; type: string; id?: ObjectId; fields: Record<string, Value> }
    | { kind: 'array'; type: string; id?: ObjectId; elements: Value[]; length?: number }
    | { kind: 'text'; type: string; id?: ObjectId; text: string }
    | { kind: 'ref'; type: string; id: ObjectId }
    | { kind: 'cycle'; type: string; id: ObjectId }
    | { kind: 'truncated'; type: string }
    | { kind: 'skipped'; type: string };

export type ValueKind = Value['kind'];

/**
 * Values at one point of a call, keyed by the `captureId` from the `captured` of the call's target in run.json, as a
 * decimal string. E.g.
 * ```json
 * {
 *   "0": { "kind": "string", "type": "java.lang.String", "value": "a\nb" },
 *   "1": { "kind": "primitive", "type": "int", "value": 0 }
 * }
 * ```
 */
export type Snapshot = Record<string, Value>;

export type Outcome =
    { kind: 'returned' } | { kind: 'threw'; exception: string; message?: string | null };

export interface RecordedCall {
    /** Position in `Trace.calls`: 0, 1, 2, … without gaps. */
    callIndex: number;
    /** The `targetId` in run.json of the procedure this call is to. */
    target: number;
    /** The `threadId` of the thread that started the call. Every call has it when the trace has `threads`. */
    thread?: number;
    entry: Snapshot;
    /** `null` when the call didn't finish; missing when the backend doesn't record exit state. */
    exit?: Snapshot | null;
    /** Missing when the call didn't finish or the backend doesn't record outcomes. */
    outcome?: Outcome;
}

export interface RecordedThread {
    /** Position in `Trace.threads`: 0, 1, 2, … without gaps. Meaningful only within one trace.json. */
    threadId: number;
    /** The thread's id as the language gives it, e.g. `"14"`. */
    nativeId: string;
    /** The name at the thread's first recorded call; `null` or missing when it has none. */
    name?: string | null;
}

export interface Trace {
    schemaVersion: number;
    /** Missing when the backend doesn't record threads; then no call has `thread`. */
    threads?: RecordedThread[];
    calls: RecordedCall[];
}
