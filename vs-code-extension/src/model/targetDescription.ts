/** Types for the output of the backend's `describe-target` command (describe-target.schema.json). */

export interface CapturableValue {
    /** Chosen by the backend and passed back to it unchanged when recording. */
    captureKey: string;
    kind: 'argument' | 'field';
    /** Name in the source, shown only in the choice list. */
    name: string;
    type: string;
    /** Set for fields only. */
    static?: boolean;
}

export interface TargetDescription {
    schemaVersion: number;
    /** In the backend's own notation; stored and passed back unchanged, never parsed. */
    signature: string;
    displayName: string;
    location: { file: string; line: number };
    capturable: CapturableValue[];
    typeNames?: Record<string, string>;
    /**
     * The backend part the backend proposes for a configuration that has none yet, in its own keys; stored as it is,
     * never read.
     */
    suggestedOptions?: Record<string, unknown>;
    /** What the backend couldn't fill in `suggestedOptions`; shown to the user. */
    suggestedOptionsNotes?: string[];
}

export const describeTargetErrorKinds = ['noTarget', 'unsupported', 'unresolved'] as const;

export interface DescribeTargetError {
    kind: (typeof describeTargetErrorKinds)[number];
    /** Says what to do; shown to the user as it is. */
    message: string;
}
