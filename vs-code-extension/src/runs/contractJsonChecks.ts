/** The `schemaVersion` this extension reads. */
export const SUPPORTED_SCHEMA_VERSION = 1;

export type JsonObjectParse =
    { ok: true; data: Record<string, unknown> } | { ok: false; reason: string };

/** Parses `text` as a JSON object with a supported `schemaVersion`. `fileName` is used in the reasons. */
export function parseVersionedJsonObject(text: string, fileName: string): JsonObjectParse {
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
            reason: `This run was written by a newer backend (schemaVersion ${version}); update the extension`,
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
