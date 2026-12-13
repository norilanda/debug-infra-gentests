import { describe, expect, it } from 'vitest';
import { escapeRegExp, formatDate } from '../src/helpers';

describe('formatDate', () => {
    it('formats a date in local time', () => {
        expect(formatDate('2026-03-05T07:04:09')).toBe('2026-03-05 07:04');
    });

    it('returns text that is not a date as it is', () => {
        expect(formatDate('yesterday')).toBe('yesterday');
    });
});

describe('escapeRegExp', () => {
    it('makes every special character match only itself', () => {
        const special = '.*+?^${}()|[]\\';
        const pattern = new RegExp(`^${escapeRegExp(special)}$`);
        expect(pattern.test(special)).toBe(true);
        expect(pattern.test('x'.repeat(special.length))).toBe(false);
    });

    it('leaves other characters as they are', () => {
        expect(escapeRegExp('calc-2 "name"')).toBe('calc-2 "name"');
    });
});
