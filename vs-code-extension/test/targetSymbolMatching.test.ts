import { describe, expect, it } from 'vitest';
import { findTargetSymbol } from '../src/recording/targetSymbolMatching';

describe('findTargetSymbol', () => {
    const overloads = [
        { name: 'Calculator()', containerName: 'Calculator', line: 3 },
        { name: 'add(int, int)', containerName: 'Calculator', line: 5 },
        { name: 'add(double,double)', containerName: 'Calculator', line: 9 },
    ];

    it('finds the overload whose parameter types match, spaces ignored', () => {
        expect(findTargetSymbol(overloads, 'Calculator.add(double, double)')?.line).toBe(9);
        expect(findTargetSymbol(overloads, 'Calculator.add(int,int)')?.line).toBe(5);
    });

    it('takes the method of the nested class the display name ends with', () => {
        const nested = [
            { name: 'add(int, int)', containerName: 'Calculator', line: 5 },
            { name: 'add(int, int)', containerName: 'Helper<T>', line: 20 },
            { name: 'add', containerName: 'Calculator.Helper', line: 30 },
        ];
        expect(findTargetSymbol(nested, 'Calculator.Helper.add(int,int)')?.line).toBe(20);
        expect(findTargetSymbol(nested, 'Calculator.add(int,int)')?.line).toBe(5);
        expect(findTargetSymbol(nested.slice(2), 'Calculator.Helper.add(int,int)')?.line).toBe(30);
    });

    it('ignores type parameters in the class name, also nested ones and ones before the last dot', () => {
        const generic = [
            { name: 'add(int)', containerName: 'Outer', line: 1 },
            { name: 'add(int)', containerName: 'Outer<T>.Inner', line: 2 },
            { name: 'put(int)', containerName: 'Outer', line: 3 },
            { name: 'put(int)', containerName: 'Cache<K, List<V>>', line: 4 },
        ];
        expect(findTargetSymbol(generic, 'Outer.Inner.add(int)')?.line).toBe(2);
        expect(findTargetSymbol(generic, 'Outer.Cache.put(int)')?.line).toBe(4);
    });

    it('falls back to the first symbol with the name when the language shows no parameters', () => {
        const plainNames = [
            { name: 'subtract', containerName: undefined, line: 2 },
            { name: 'add', containerName: undefined, line: 7 },
        ];
        expect(findTargetSymbol(plainNames, 'Calculator.add(int, int)')?.line).toBe(7);
        expect(findTargetSymbol(overloads, 'Calculator.add(long, long)')?.line).toBe(5);
    });

    it('does not take a method whose name only starts with the target name', () => {
        expect(
            findTargetSymbol(
                [{ name: 'addAll(int)', containerName: 'Calculator', line: 1 }],
                'Calculator.add(int)',
            ),
        ).toBeUndefined();
    });
});
