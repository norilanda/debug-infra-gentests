import { describe, expect, it } from 'vitest';
import {
    repeatedCallsText,
    testDisplayName,
    testGroupName,
    testsByGroupName,
    type GeneratedTest,
} from '../src/model/tests';

const test = (testId: string, extra: Partial<GeneratedTest> = {}): GeneratedTest => ({
    testId,
    callIndices: [],
    ...extra,
});

describe('testDisplayName and testGroupName', () => {
    it('use name and group when the test has them', () => {
        const withNames = test('7', { name: 'adds', group: 'Calc' });
        expect(testDisplayName(withNames)).toBe('adds');
        expect(testGroupName(withNames)).toBe('Calc');
    });

    it.each([
        ['com.example.CalcTest#testAdd', 'testAdd', 'com.example.CalcTest'],
        ['a#b#c', 'b#c', 'a'],
        ['42', '42', undefined],
        ['#testAdd', 'testAdd', undefined],
        ['CalcTest#', 'CalcTest#', 'CalcTest'],
    ])('split %s at the first # without them', (testId, name, group) => {
        expect(testDisplayName(test(testId))).toBe(name);
        expect(testGroupName(test(testId))).toBe(group);
    });
});

describe('testsByGroupName', () => {
    it('keeps the order groups first appear in and puts ungrouped tests last', () => {
        const tests = [test('B#1'), test('loose'), test('A#1'), test('B#2')];

        const groups = testsByGroupName(tests);

        expect([...groups.keys()]).toEqual(['B', 'A', undefined]);
        expect(groups.get('B')?.map((t) => t.testId)).toEqual(['B#1', 'B#2']);
        expect(groups.get(undefined)?.map((t) => t.testId)).toEqual(['loose']);
    });

    it('has no ungrouped entry when every test has a group', () => {
        expect([...testsByGroupName([test('A#1')]).keys()]).toEqual(['A']);
    });
});

describe('repeatedCallsText', () => {
    it.each([
        [[], 'no recorded call'],
        [[4], 'call 4'],
        [[0, 2], 'calls 0, 2'],
        [[3, 4, 7], 'calls 3, 4, 7'],
        [[3, 4, 7, 9, 12], 'calls 3, 4, 7 and 2 more'],
    ])('describes %j as %s', (callIndices, text) => {
        expect(repeatedCallsText(test('T#a', { callIndices }))).toBe(text);
    });
});
