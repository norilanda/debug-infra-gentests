import {
    describeTargetErrorKinds,
    type CapturableValue,
    type DescribeTargetError,
    type TargetDescription,
} from '../model/targetDescription';
import { isNonEmptyString, isObject, parseVersionedJsonObject } from '../runs/contractJsonChecks';

export type DescribeTargetOutcome =
    | { kind: 'description'; description: TargetDescription }
    /** The backend's answer that there is nothing to record at the line; its message is for the user. */
    | { kind: 'error'; error: DescribeTargetError }
    /** The backend itself failed or broke the contract; `reason` goes next to its stderr. */
    | { kind: 'backendFailure'; reason: string };

const outputName = 'describe-target output';

/**
 * Checks the stdout of `describe-target` that ended with `exitCode`: 0 must come with a target description, 1 with an
 * error document; anything else is a failure of the backend.
 */
export function parseAndValidateDescribeTargetOutput(
    stdout: string,
    exitCode: number,
): DescribeTargetOutcome {
    if (exitCode !== 0 && exitCode !== 1) {
        return {
            kind: 'backendFailure',
            reason: `describe-target ended with exit code ${exitCode}`,
        };
    }
    const parsed = parseVersionedJsonObject(stdout, outputName, 'The describe-target output');
    if (!parsed.ok) {
        return { kind: 'backendFailure', reason: parsed.reason };
    }
    const data = parsed.data;

    // A document with `error` is an error document, whatever other keys it has
    const isErrorDocument = 'error' in data;
    if (isErrorDocument !== (exitCode === 1)) {
        return {
            kind: 'backendFailure',
            reason: isErrorDocument
                ? 'describe-target printed an error document but ended with exit code 0'
                : 'describe-target printed a target description but ended with exit code 1',
        };
    }
    const problem = isErrorDocument ? errorDocumentProblem(data) : targetDescriptionProblem(data);
    if (problem) {
        return { kind: 'backendFailure', reason: problem };
    }
    return isErrorDocument
        ? { kind: 'error', error: data.error as DescribeTargetError }
        : { kind: 'description', description: data as unknown as TargetDescription };
}

function errorDocumentProblem(data: Record<string, unknown>): string | undefined {
    const error = data.error;
    const valid =
        isObject(error) &&
        (describeTargetErrorKinds as readonly unknown[]).includes(error.kind) &&
        isNonEmptyString(error.message);
    return valid ? undefined : `"error" in ${outputName} has the wrong shape`;
}

function targetDescriptionProblem(data: Record<string, unknown>): string | undefined {
    const checks: [string, boolean][] = [
        ['signature', isNonEmptyString(data.signature)],
        ['displayName', isNonEmptyString(data.displayName)],
        ['location', isLocation(data.location)],
        ['capturable', Array.isArray(data.capturable) && data.capturable.every(isCapturableValue)],
    ];
    for (const [key, valid] of checks) {
        if (!(key in data)) {
            return `${outputName} is missing the required key "${key}"`;
        }
        if (!valid) {
            return `"${key}" in ${outputName} has the wrong shape`;
        }
    }
    if (data.typeNames !== undefined && !isTypeNames(data.typeNames)) {
        return `"typeNames" in ${outputName} has the wrong shape`;
    }
    if (data.suggestedOptions !== undefined && !isObject(data.suggestedOptions)) {
        return `"suggestedOptions" in ${outputName} has the wrong shape`;
    }
    const notes = data.suggestedOptionsNotes;
    if (notes !== undefined && !(Array.isArray(notes) && notes.every(isNonEmptyString))) {
        return `"suggestedOptionsNotes" in ${outputName} has the wrong shape`;
    }
    const repeatedKey = firstRepeatedCaptureKey(data.capturable as CapturableValue[]);
    if (repeatedKey !== undefined) {
        return `captureKey "${repeatedKey}" appears twice in ${outputName}`;
    }
    return undefined;
}

function isLocation(value: unknown): boolean {
    return (
        isObject(value) &&
        isNonEmptyString(value.file) &&
        Number.isInteger(value.line) &&
        (value.line as number) >= 1
    );
}

function isCapturableValue(value: unknown): boolean {
    if (
        !isObject(value) ||
        !isNonEmptyString(value.captureKey) ||
        !isNonEmptyString(value.name) ||
        !isNonEmptyString(value.type)
    ) {
        return false;
    }
    return (
        value.kind === 'argument' || (value.kind === 'field' && typeof value.static === 'boolean')
    );
}

function isTypeNames(value: unknown): boolean {
    return isObject(value) && Object.values(value).every(isNonEmptyString);
}

function firstRepeatedCaptureKey(values: CapturableValue[]): string | undefined {
    const seen = new Set<string>();
    for (const { captureKey } of values) {
        if (seen.has(captureKey)) {
            return captureKey;
        }
        seen.add(captureKey);
    }
    return undefined;
}
