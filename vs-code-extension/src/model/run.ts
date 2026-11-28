export interface CapturedIdentifier {
    captureId: number;
    kind: 'argument' | 'field';
    name: string;
    type: string;
}

/** A procedure whose calls were recorded. */
export interface Target {
    /** Position in `RunSummary.targets`: 0, 1, 2, … without gaps. Calls in trace.json refer to it. */
    targetId: number;
    signature: string;
    /** Keys of the snapshots of this target's calls. `captureId`s are unique within this target only. */
    captured: CapturedIdentifier[];
}

/** Contents of `run.json`. Optional keys are the ones the contract allows to be missing. */
export interface RunSummary {
    schemaVersion: number;
    language: string;
    targets: Target[];
    typeNames?: Record<string, string>;
    traceMode?: string;
    counts?: { calls?: number; tests?: number };
    status: 'ok' | 'failed';
    error?: string;
    createdAt: string;
}

/** The short display name of a type, from the run's `typeNames`, or the type as it is. */
export function displayType(run: RunSummary, type: string): string {
    return run.typeNames?.[type] ?? type;
}
