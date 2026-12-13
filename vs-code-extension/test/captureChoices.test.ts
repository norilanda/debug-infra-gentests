import { describe, expect, it } from 'vitest';
import type { TargetDescription } from '../src/model/targetDescription';
import { captureChoices, captureNamesOf } from '../src/recording/captureChoices';

const withdraw: TargetDescription = {
    schemaVersion: 1,
    signature: 'com.example.Account.withdraw(int)',
    displayName: 'Account.withdraw(int)',
    location: { file: '/src/com/example/Account.java', line: 24 },
    capturable: [
        { captureKey: 'arg:0', kind: 'argument', name: 'amount', type: 'int' },
        {
            captureKey: 'field:owner',
            kind: 'field',
            name: 'owner',
            type: 'java.lang.String',
            static: false,
        },
        { captureKey: 'static:count', kind: 'field', name: 'count', type: 'int', static: true },
    ],
    typeNames: { 'java.lang.String': 'String' },
};

describe('captureChoices', () => {
    it('ticks the arguments and leaves the fields unticked for a new target', () => {
        expect(captureChoices(withdraw).map((c) => [c.captureKey, c.picked])).toEqual([
            ['arg:0', true],
            ['field:owner', false],
            ['static:count', false],
        ]);
    });

    it('ticks what is stored for a target that is already in the configuration', () => {
        expect(
            captureChoices(withdraw, ['static:count']).map((c) => [c.captureKey, c.picked]),
        ).toEqual([
            ['arg:0', false],
            ['field:owner', false],
            ['static:count', true],
        ]);
    });

    it('shows source names with short type names and marks static fields', () => {
        expect(captureChoices(withdraw).map((c) => [c.label, c.description])).toEqual([
            ['amount', 'int'],
            ['owner', 'String'],
            ['count', 'static int'],
        ]);
    });
});

describe('captureNamesOf', () => {
    it('names arguments as in the source and marks fields and static fields', () => {
        expect(captureNamesOf(withdraw, ['static:count', 'arg:0', 'field:owner'])).toEqual([
            'static field count',
            'amount',
            'field owner',
        ]);
    });
});
