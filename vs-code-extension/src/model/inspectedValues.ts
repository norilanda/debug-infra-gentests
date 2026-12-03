import type { CapturedIdentifier, RunSummary } from './run';
import type { ObjectId, Snapshot, Value } from './trace';
import { valueAsShortText } from './valueFormatting';

/** A field or array element, shown as a child row in the inspector. */
export interface ChildValue {
    /** The field name, or `[i]` for an element. */
    name: string;
    value: Value;
}

export function childValues(value: Value): ChildValue[] {
    switch (value.kind) {
        case 'object':
            return Object.entries(value.fields).map(([name, field]) => ({ name, value: field }));
        case 'array':
            return value.elements.map((element, i) => ({ name: `[${i}]`, value: element }));
        default:
            return [];
    }
}

export function unrecordedElementCount(value: Value): number {
    return value.kind === 'array' && value.length !== undefined
        ? Math.max(value.length - value.elements.length, 0)
        : 0;
}

/** Each object's path in `snapshot` by its `id`, e.g. `arg0.next`, so `ref` and `cycle` can name what they point to. */
export function objectPathsById(
    snapshot: Snapshot,
    captured: CapturedIdentifier[],
): Map<ObjectId, string> {
    const paths = new Map<ObjectId, string>();

    const visit = (value: Value, path: string) => {
        const canBePointedTo =
            value.kind === 'object' || value.kind === 'array' || value.kind === 'text';
        const objectId = canBePointedTo ? value.id : undefined;
        const isFirstPlaceOfId = objectId !== undefined && !paths.has(objectId);

        if (isFirstPlaceOfId) {
            paths.set(objectId, path);
        }

        for (const child of childValues(value)) {
            visit(
                child.value,
                child.name.startsWith('[') ? path + child.name : `${path}.${child.name}`,
            );
        }
    };

    for (const identifier of captured) {
        const value = snapshot[String(identifier.captureId)];
        if (value) {
            visit(value, identifier.name);
        }
    }

    return paths;
}

/** The value text of one inspector row, e.g. `"a full string"` or `{…}`: children get rows of their own. */
export function inspectedValueText(
    value: Value,
    run: RunSummary,
    pathsById: Map<ObjectId, string>,
): string {
    switch (value.kind) {
        case 'string':
            return JSON.stringify(value.value);
        case 'object':
            return Object.keys(value.fields).length === 0 ? '{}' : '{…}';
        case 'array': {
            const length = value.length ?? value.elements.length;
            return `[${length} ${length === 1 ? 'element' : 'elements'}]`;
        }
        case 'text':
            return value.text;
        case 'ref':
            return `→ same object as ${pathsById.get(value.id) ?? `#${value.id}`}`;
        case 'cycle':
            return `↺ cycle back to ${pathsById.get(value.id) ?? `#${value.id}`}`;
        case 'truncated':
            return 'truncated';
        case 'skipped':
            return 'not recorded';
        default:
            return valueAsShortText(value, run);
    }
}

export function isLabelKind(value: Value): boolean {
    return (
        value.kind === 'ref' ||
        value.kind === 'cycle' ||
        value.kind === 'truncated' ||
        value.kind === 'skipped'
    );
}
