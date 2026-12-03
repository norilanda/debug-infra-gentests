import { formatCount } from '../helpers';

export type CallIndexParse = { ok: true; callIndex: number } | { ok: false; reason: string };

/**
 * Reads `text` as the index of one of `callCount` calls (0-based). Spaces and thousands separators are allowed, as
 * the pager shows them, e.g. `1,500`.
 */
export function parseCallIndex(text: string, callCount: number): CallIndexParse {
    const lastIndex = callCount - 1;
    const allowedRangeText = `a call index from 0 to ${formatCount(lastIndex)}`;

    if (callCount === 0) {
        return { ok: false, reason: 'The trace has no calls.' };
    }

    const digits = text.replace(/[\s,]/g, '');
    if (!/^\d+$/.test(digits)) {
        return { ok: false, reason: `Enter ${allowedRangeText}.` };
    }

    const callIndex = Number(digits);
    if (callIndex > lastIndex) {
        return { ok: false, reason: `There is no call ${digits}. Enter ${allowedRangeText}.` };
    }

    return { ok: true, callIndex };
}
