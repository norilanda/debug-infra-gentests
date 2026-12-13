import { readFile } from 'node:fs/promises';

/** The `schemaVersion` this extension reads. */
export const SUPPORTED_SCHEMA_VERSION = 1;

/** Why a contract file can't be used; shown to the user. */
export type LoadFailure = { ok: false; reason: string };

export type JsonObjectParse = { ok: true; data: Record<string, unknown> } | LoadFailure;

/**
 * Parses `text` as a JSON object with a supported `schemaVersion`. `fileName` is used in the reasons;
 * `newerVersionSubject` starts the one for a newer version, e.g. `This run was written by a newer backend`.
 */
export function parseVersionedJsonObject(
    text: string,
    fileName: string,
    newerVersionSubject = 'This run',
): JsonObjectParse {
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch (e) {
        return { ok: false, reason: `${fileName} is not valid JSON: ${(e as Error).message}` };
    }
    if (!isObject(data)) {
        return { ok: false, reason: `${fileName} is not a JSON object` };
    }

    const version = data.schemaVersion;
    if (version === undefined) {
        return { ok: false, reason: `${fileName} has no schemaVersion` };
    }
    if (!Number.isInteger(version)) {
        return { ok: false, reason: `schemaVersion in ${fileName} is not an integer` };
    }
    if ((version as number) > SUPPORTED_SCHEMA_VERSION) {
        return {
            ok: false,
            reason: `${newerVersionSubject} was written by a newer backend (schemaVersion ${version}); update the extension`,
        };
    }
    if (version !== SUPPORTED_SCHEMA_VERSION) {
        return { ok: false, reason: `Unsupported schemaVersion ${version} in ${fileName}` };
    }
    return { ok: true, data };
}

export function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isNonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0;
}

/** Reads the file and checks it with `parseAndValidate`; a file that can't be read gives `Cannot read <fileName>: …`. */
export async function readContractJson<Load>(
    path: string,
    fileName: string,
    parseAndValidate: (text: string) => Load | LoadFailure,
): Promise<Load | LoadFailure> {
    let text: string;
    try {
        text = await readFile(path, 'utf8');
    } catch (e) {
        return { ok: false, reason: `Cannot read ${fileName}: ${(e as Error).message}` };
    }
    return parseAndValidate(text);
}

/** Reads the list under `key`, e.g. `calls` in trace.json, and checks that the key is there and holds a list. */
export function readRequiredList(
    data: Record<string, unknown>,
    key: string,
    fileName: string,
): { ok: true; items: unknown[] } | LoadFailure {
    const items = data[key];
    if (items === undefined) {
        return { ok: false, reason: `${fileName} is missing the required key "${key}"` };
    }
    if (!Array.isArray(items)) {
        return { ok: false, reason: `"${key}" in ${fileName} has the wrong shape` };
    }
    return { ok: true, items };
}

/**
 * The problem with the first item that has one, e.g. `Call 3 in trace.json: missing the required key "entry"`, or
 * `undefined` when every item is fine. `problemOf` gets each item and its position.
 */
export function findFirstItemProblem(
    items: unknown[],
    itemLabel: string,
    fileName: string,
    problemOf: (item: unknown, index: number) => string | undefined,
): string | undefined {
    for (let i = 0; i < items.length; i++) {
        const problem = problemOf(items[i], i);
        if (problem) {
            return `${itemLabel} ${i} in ${fileName}: ${problem}`;
        }
    }
    return undefined;
}

/**
 * The problem with the first item whose `testId` an earlier item has, e.g. `Test 1 in tests.json: testId "T#a" appears
 * twice`, or `undefined`.
 */
export function findRepeatedTestId(
    items: unknown[],
    itemLabel: string,
    fileName: string,
): string | undefined {
    const seenTestIds = new Set<string>();
    for (let i = 0; i < items.length; i++) {
        const { testId } = items[i] as { testId: string };
        if (seenTestIds.has(testId)) {
            return `${itemLabel} ${i} in ${fileName}: testId "${testId}" appears twice`;
        }
        seenTestIds.add(testId);
    }
    return undefined;
}
