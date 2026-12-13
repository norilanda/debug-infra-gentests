/** Local date and time as `YYYY-MM-DD HH:mm`, or the text as it is if it isn't a date. */
export function formatDate(text: string): string {
    const date = new Date(text);
    if (Number.isNaN(date.getTime())) {
        return text;
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    return (
        `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
        `${pad(date.getHours())}:${pad(date.getMinutes())}`
    );
}

/** A number with thousands separators, e.g. `10,000`. */
export function formatCount(n: number): string {
    return n.toLocaleString('en-US');
}

/** `text` with the characters that mean something in a regular expression escaped, so it matches only itself. */
export function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
