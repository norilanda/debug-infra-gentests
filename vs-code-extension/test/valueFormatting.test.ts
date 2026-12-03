import { describe, expect, it } from 'vitest';
import type { RunSummary } from '../src/model/run';
import type { RecordedCall, Value } from '../src/model/trace';
import {
    MAX_ARGUMENT_SUMMARY_LENGTH,
    entryArgumentsAsShortText,
    valueAsShortText,
} from '../src/model/valueFormatting';

const run: RunSummary = {
    schemaVersion: 1,
    language: 'java',
    targets: [
        {
            targetId: 0,
            signature: 'C.m(String,int)',
            captured: [
                { captureId: 0, kind: 'argument', name: 'arg0', type: 'java.lang.String' },
                { captureId: 1, kind: 'field', name: 'count', type: 'int' },
                { captureId: 2, kind: 'argument', name: 'arg1', type: 'int' },
            ],
        },
    ],
    typeNames: { 'com.example.Account': 'Account' },
    status: 'ok',
    createdAt: '2026-11-29T12:00:00Z',
};

const callWithEntry = (entry: RecordedCall['entry']): RecordedCall => ({
    callIndex: 0,
    target: 0,
    entry,
});

describe('valueAsShortText', () => {
    it.each<[Value, string]>([
        [{ kind: 'primitive', type: 'int', value: 42 }, '42'],
        [{ kind: 'primitive', type: 'char', value: ',' }, "','"],
        [{ kind: 'primitive', type: 'char', value: '\n' }, "'\\n'"],
        [{ kind: 'primitive', type: 'char', value: "'" }, "'\\''"],
        [{ kind: 'primitive', type: 'double', value: '-Infinity' }, '-Infinity'],
        [{ kind: 'primitive', type: 'long', value: '9223372036854775807' }, '9223372036854775807'],
        [{ kind: 'string', type: 'java.lang.String', value: 'a\nb' }, '"a\\nb"'],
        [{ kind: 'null', type: 'java.lang.String' }, 'null'],
        [{ kind: 'object', type: 'com.example.Account', fields: {} }, 'Account {…}'],
        [{ kind: 'object', type: 'com.example.Point', fields: {} }, 'com.example.Point {…}'],
        [
            {
                kind: 'array',
                type: 'int[]',
                elements: [{ kind: 'primitive', type: 'int', value: 1 }],
            },
            '[1 element]',
        ],
        [{ kind: 'array', type: 'int[]', elements: [], length: 1000 }, '[1000 elements]'],
        [{ kind: 'text', type: 'java.util.HashMap', text: '{a=1,\n b=2}' }, '{a=1, b=2}'],
        [{ kind: 'ref', type: 'com.example.Account', id: 3 }, 'ref #3'],
        [{ kind: 'cycle', type: 'com.example.Account', id: 0 }, 'cycle #0'],
        [{ kind: 'truncated', type: 'com.example.Account' }, '…'],
        [{ kind: 'skipped', type: 'char' }, '?'],
    ])('summarizes %j as %s', (value, expected) => {
        expect(valueAsShortText(value, run)).toBe(expected);
    });

    it('shortens a long string and keeps the quotes', () => {
        const summary = valueAsShortText(
            { kind: 'string', type: 'java.lang.String', value: 'x'.repeat(100) },
            run,
        );
        expect(summary).toBe(`"${'x'.repeat(39)}…"`);
    });
});

describe('entryArgumentsAsShortText', () => {
    it('lists the arguments in the order of captured and leaves out fields', () => {
        const call = callWithEntry({
            '2': { kind: 'primitive', type: 'int', value: 7 },
            '1': { kind: 'primitive', type: 'int', value: 99 },
            '0': { kind: 'string', type: 'java.lang.String', value: 'abc' },
        });
        expect(entryArgumentsAsShortText(call, run)).toBe('"abc", 7');
    });

    it('shows ? for an argument missing from the snapshot', () => {
        const call = callWithEntry({ '2': { kind: 'primitive', type: 'int', value: 7 } });
        expect(entryArgumentsAsShortText(call, run)).toBe('?, 7');
    });

    it('is empty for a target not listed in run.json', () => {
        expect(entryArgumentsAsShortText({ ...callWithEntry({}), target: 5 }, run)).toBe('');
    });

    it(`shortens a summary longer than ${MAX_ARGUMENT_SUMMARY_LENGTH} characters`, () => {
        const longString: Value = {
            kind: 'string',
            type: 'java.lang.String',
            value: 'y'.repeat(100),
        };
        const threeStringArguments = [0, 1, 2].map((captureId) => ({
            captureId,
            kind: 'argument' as const,
            name: `arg${captureId}`,
            type: 'java.lang.String',
        }));
        const runWithThreeStringArguments: RunSummary = {
            ...run,
            targets: [{ ...run.targets[0], captured: threeStringArguments }],
        };
        const call = callWithEntry({ '0': longString, '1': longString, '2': longString });
        const summary = entryArgumentsAsShortText(call, runWithThreeStringArguments);
        expect(summary).toHaveLength(MAX_ARGUMENT_SUMMARY_LENGTH);
        expect(summary.endsWith('…')).toBe(true);
    });
});
