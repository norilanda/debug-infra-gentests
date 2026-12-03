import { displayType, type RunSummary } from './run';
import type { RecordedCall, Value } from './trace';

/** Longest string or text value shown in a summary; longer ones end with `…`. */
const MAX_SHOWN_STRING_LENGTH = 40;

/** Longest argument summary of a timeline row; a longer one ends with `…`. */
export const MAX_ARGUMENT_SUMMARY_LENGTH = 120;

/**
 * The entry values of `call`'s arguments on one line, in the order of `captured` in run.json, e.g. `"a\nb", 0`.
 * Objects and arrays are shortened to their type or length; the state inspector shows them in full.
 */
export function entryArgumentsAsShortText(call: RecordedCall, run: RunSummary): string {
    const captured = run.targets[call.target]?.captured ?? [];
    const summary = captured
        .filter((c) => c.kind === 'argument')
        .map((c) => {
            const value = call.entry[String(c.captureId)];
            return value ? valueAsShortText(value, run) : '?';
        })
        .join(', ');
    return shortenTo(summary, MAX_ARGUMENT_SUMMARY_LENGTH);
}

/** One value as a short piece of text, e.g. `"abc"`, `42`, `null`, `Account {…}`, `[3 elements]`. */
export function valueAsShortText(value: Value, run: RunSummary): string {
    switch (value.kind) {
        case 'primitive':
            // A char arrives as a one-character string; quoted and escaped so `'\n'` or `','` stays on one line.
            // Longer strings are NaN, Infinity or big integers, shown as they are.
            return typeof value.value === 'string' && value.value.length === 1
                ? `'${JSON.stringify(value.value).slice(1, -1).replace(/'/g, "\\'")}'`
                : String(value.value);
        case 'string':
            // JSON quoting shows escapes like \n, so the summary stays on one line.
            return JSON.stringify(shortenTo(value.value, MAX_SHOWN_STRING_LENGTH));
        case 'null':
            return 'null';
        case 'object':
            return `${displayType(run, value.type)} {…}`;
        case 'array': {
            const length = value.length ?? value.elements.length;
            return `[${length} ${length === 1 ? 'element' : 'elements'}]`;
        }
        case 'text':
            return shortenTo(value.text.replace(/\s+/g, ' '), MAX_SHOWN_STRING_LENGTH);
        case 'ref':
            return `ref #${value.id}`;
        case 'cycle':
            return `cycle #${value.id}`;
        case 'truncated':
            return '…';
        case 'skipped':
            return '?';
    }
}

function shortenTo(text: string, maxLength: number): string {
    return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
}
