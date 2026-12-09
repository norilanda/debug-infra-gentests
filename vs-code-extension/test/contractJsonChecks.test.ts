import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    findFirstItemProblem,
    readContractJson,
    readRequiredList,
} from '../src/runs/contractJsonChecks';

describe('readContractJson', () => {
    const parseAsText = (text: string) => ({ ok: true as const, text });

    it('passes the file text to the check', async () => {
        const path = join(mkdtempSync(join(tmpdir(), 'contract-')), 'x.json');
        writeFileSync(path, '{"a": 1}');

        expect(await readContractJson(path, 'x.json', parseAsText)).toEqual({
            ok: true,
            text: '{"a": 1}',
        });
    });

    it('names the file it cannot read', async () => {
        const missingPath = join(mkdtempSync(join(tmpdir(), 'contract-')), 'missing.json');

        const load = await readContractJson(missingPath, 'tests.json', parseAsText);

        expect(load.ok).toBe(false);
        expect(load.ok ? '' : load.reason).toMatch(/^Cannot read tests\.json: /);
    });
});

describe('readRequiredList', () => {
    it.each([
        [{ calls: [1] }, { ok: true, items: [1] }],
        [{}, { ok: false, reason: 'trace.json is missing the required key "calls"' }],
        [{ calls: {} }, { ok: false, reason: '"calls" in trace.json has the wrong shape' }],
    ])('reads %j', (data, expected) => {
        expect(readRequiredList(data, 'calls', 'trace.json')).toEqual(expected);
    });
});

describe('findFirstItemProblem', () => {
    const negativeNumberAt = (item: unknown, index: number) =>
        (item as number) < 0 ? `${String(item)} at ${index} is negative` : undefined;

    it('names the first item with a problem and its position', () => {
        expect(findFirstItemProblem([1, -2, -3], 'Call', 'trace.json', negativeNumberAt)).toBe(
            'Call 1 in trace.json: -2 at 1 is negative',
        );
    });

    it('is undefined when every item is fine', () => {
        expect(
            findFirstItemProblem([1, 2], 'Call', 'trace.json', negativeNumberAt),
        ).toBeUndefined();
    });
});
