import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    childValues,
    inspectedValueText,
    objectPathsById,
    unrecordedElementCount,
} from '../src/model/inspectedValues';
import type { RunSummary } from '../src/model/run';
import type { Trace, Value } from '../src/model/trace';
import { examplesDir } from './helpers/schemaValidation';

const readExampleJson = async <T>(file: string): Promise<T> =>
    JSON.parse(await readFile(join(examplesDir, 'objects', file), 'utf-8')) as T;

const run: RunSummary = {
    schemaVersion: 1,
    language: 'java',
    targets: [],
    status: 'ok',
    createdAt: '2026-12-03T12:00:00Z',
};

const string = (value: string): Value => ({ kind: 'string', type: 'java.lang.String', value });

describe('objectPathsById', () => {
    it('names each object of the objects example by its path from a captured name', async () => {
        const exampleRun = await readExampleJson<RunSummary>('run.json');
        const trace = await readExampleJson<Trace>('trace.json');
        const paths = objectPathsById(trace.calls[0].entry, exampleRun.targets[0].captured);
        expect(Object.fromEntries(paths)).toEqual({
            1: 'arg0',
            2: 'arg0.next',
            3: 'arg1',
            4: 'arg0.tags',
        });
    });

    it('keeps the first place of an id and names array elements by index', () => {
        const shared: Value = { kind: 'object', type: 'A', id: 7, fields: {} };
        const paths = objectPathsById(
            {
                '0': { kind: 'array', type: 'A[]', id: 1, elements: [string('x'), shared] },
                '1': shared,
            },
            [
                { captureId: 0, kind: 'argument', name: 'items', type: 'A[]' },
                { captureId: 1, kind: 'field', name: 'last', type: 'A' },
            ],
        );
        expect(paths.get(7)).toBe('items[1]');
    });
});

describe('inspectedValueText', () => {
    const pathsById = new Map([[1, 'arg0']]);

    it.each<[Value, string]>([
        [
            string('a long string that the timeline would shorten, shown in full'),
            '"a long string that the timeline would shorten, shown in full"',
        ],
        [string('a\nb'), '"a\\nb"'],
        [{ kind: 'primitive', type: 'char', value: '\n' }, "'\\n'"],
        [{ kind: 'primitive', type: 'double', value: 'NaN' }, 'NaN'],
        [{ kind: 'null', type: 'A' }, 'null'],
        [{ kind: 'object', type: 'A', fields: {} }, '{}'],
        [{ kind: 'object', type: 'A', fields: { x: string('x') } }, '{…}'],
        [{ kind: 'array', type: 'int[]', elements: [], length: 5 }, '[5 elements]'],
        [{ kind: 'text', type: 'java.util.ArrayList', text: '[a, b]' }, '[a, b]'],
        [{ kind: 'ref', type: 'A', id: 1 }, '→ same object as arg0'],
        [{ kind: 'cycle', type: 'A', id: 1 }, '↺ cycle back to arg0'],
        [{ kind: 'ref', type: 'A', id: 9 }, '→ same object as #9'],
        [{ kind: 'truncated', type: 'A' }, 'truncated'],
        [{ kind: 'skipped', type: 'A' }, 'not recorded'],
    ])('shows %j as %s', (value, text) => {
        expect(inspectedValueText(value, run, pathsById)).toBe(text);
    });
});

describe('childValues and unrecordedElementCount', () => {
    it('lists the fields of an object in their order', () => {
        const value: Value = {
            kind: 'object',
            type: 'A',
            fields: { b: string('1'), a: string('2') },
        };
        expect(childValues(value).map((c) => c.name)).toEqual(['b', 'a']);
    });

    it('lists the recorded elements of an array and counts the ones left out', () => {
        const value: Value = {
            kind: 'array',
            type: 'S[]',
            elements: [string('a'), string('b')],
            length: 5,
        };
        expect(childValues(value).map((c) => c.name)).toEqual(['[0]', '[1]']);
        expect(unrecordedElementCount(value)).toBe(3);
    });

    it('counts nothing left out when the array has no length', () => {
        expect(unrecordedElementCount({ kind: 'array', type: 'S[]', elements: [] })).toBe(0);
    });
});
