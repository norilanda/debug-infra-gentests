import { readFile } from 'node:fs/promises';
import type { RunSummary } from '../model/run';
import { isNonEmptyString, isObject, parseVersionedJsonObject } from './contractJsonChecks';

export type RunLoad = { ok: true; run: RunSummary } | { ok: false; reason: string };

export function parseAndValidateRunJson(text: string): RunLoad {
    const parsed = parseVersionedJsonObject(text, 'run.json');
    if (!parsed.ok) {
        return parsed;
    }
    const data = parsed.data;

    const checks: [string, boolean][] = [
        ['language', isNonEmptyString(data.language)],
        [
            'targets',
            Array.isArray(data.targets) &&
                data.targets.length > 0 &&
                data.targets.every((target, i) => isTarget(target, i)),
        ],
        ['status', data.status === 'ok' || data.status === 'failed'],
        ['createdAt', isNonEmptyString(data.createdAt)],
    ];
    for (const [key, valid] of checks) {
        if (!(key in data)) {
            return { ok: false, reason: `run.json is missing the required key "${key}"` };
        }
        if (!valid) {
            return { ok: false, reason: `"${key}" in run.json has the wrong shape` };
        }
    }
    return { ok: true, run: data as unknown as RunSummary };
}

export async function readRunJson(path: string): Promise<RunLoad> {
    let text: string;
    try {
        text = await readFile(path, 'utf8');
    } catch (e) {
        return { ok: false, reason: `Cannot read run.json: ${(e as Error).message}` };
    }
    return parseAndValidateRunJson(text);
}

/** A target at position `index` of `targets`; its `targetId` must be `index`. */
function isTarget(value: unknown, index: number): boolean {
    return (
        isObject(value) &&
        value.targetId === index &&
        isNonEmptyString(value.signature) &&
        Array.isArray(value.captured) &&
        value.captured.every(isCapturedIdentifier)
    );
}

function isCapturedIdentifier(value: unknown): boolean {
    return (
        isObject(value) &&
        Number.isInteger(value.captureId) &&
        (value.kind === 'argument' || value.kind === 'field') &&
        isNonEmptyString(value.name) &&
        isNonEmptyString(value.type)
    );
}
