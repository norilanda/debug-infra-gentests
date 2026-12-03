import { describe, expect, it } from 'vitest';
import { parseCallIndex } from '../src/model/callIndexInput';

describe('parseCallIndex', () => {
    it.each([
        ['0', 0],
        [' 42 ', 42],
        ['1,500', 1500],
        ['9999', 9999],
    ])('reads %j as call %i', (text, callIndex) => {
        expect(parseCallIndex(text, 10000)).toEqual({ ok: true, callIndex });
    });

    it.each(['', '-1', '1.5', '1e3'])('rejects %j, naming the allowed range', (text) => {
        expect(parseCallIndex(text, 10000)).toEqual({
            ok: false,
            reason: 'Enter a call index from 0 to 9,999.',
        });
    });

    it('rejects an index past the last call', () => {
        expect(parseCallIndex('10000', 10000)).toEqual({
            ok: false,
            reason: 'There is no call 10000. Enter a call index from 0 to 9,999.',
        });
    });

    it('rejects any index when the trace has no calls', () => {
        expect(parseCallIndex('0', 0)).toEqual({ ok: false, reason: 'The trace has no calls.' });
    });
});
