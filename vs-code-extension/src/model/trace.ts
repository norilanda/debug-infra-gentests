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
 * Values at one point of a call, keyed by the `captureId` from run.json `captured`, as a decimal string. E.g.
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
    /** The thread that started the call. Either every call has it or none does. */
    thread?: { id: string; name?: string | null };
    entry: Snapshot;
    /** `null` when the call didn't finish; missing when the backend doesn't record exit state. */
    exit?: Snapshot | null;
    /** Missing when the call didn't finish or the backend doesn't record outcomes. */
    outcome?: Outcome;
}

export interface Trace {
    schemaVersion: number;
    calls: RecordedCall[];
}
