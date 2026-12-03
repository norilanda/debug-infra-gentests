import { useState } from 'preact/hooks';
import {
    childValues,
    inspectedValueText,
    isLabelKind,
    unrecordedElementCount,
} from '../../model/inspectedValues';
import { displayType, type RunSummary } from '../../model/run';
import type { ObjectId, Value } from '../../model/trace';

export interface TreeExpansion {
    isExpanded: (rowKey: string, depth: number) => boolean;
    toggle: (rowKey: string, depth: number) => void;
}

interface ValueRowProps {
    name: string;
    value: Value | undefined;
    /** The target id, the `captureId` and the path to this value, e.g. `0/2/next/[1]`. */
    rowKey: string;
    depth: number;
    run: RunSummary;
    pathsById: Map<ObjectId, string>;
    expansion: TreeExpansion;
}

const INDENT_PER_LEVEL_PX = 16;

/** Children shown at once, so a large array doesn't render thousands of rows on every step. */
const CHILDREN_PER_SHOW_MORE = 100;

export function ValueRow({ name, value, rowKey, depth, run, pathsById, expansion }: ValueRowProps) {
    const [shownChildCount, setShownChildCount] = useState(CHILDREN_PER_SHOW_MORE);
    const indent = { paddingLeft: `${depth * INDENT_PER_LEVEL_PX}px` };
    const childIndent = { paddingLeft: `${(depth + 1) * INDENT_PER_LEVEL_PX}px` };
    if (!value) {
        return (
            <div class="value-row" style={indent} role="treeitem" aria-level={depth + 1}>
                <span class="twisty" />
                <span class="value-name">{name}</span>
                <span class="value-text label">missing</span>
            </div>
        );
    }

    const children = childValues(value);
    const unrecordedCount = unrecordedElementCount(value);
    const isExpandable = children.length > 0 || unrecordedCount > 0;
    const isExpanded = isExpandable && expansion.isExpanded(rowKey, depth);
    const toggle = () => expansion.toggle(rowKey, depth);
    const hiddenChildCount = children.length - shownChildCount;
    const showMore = () => setShownChildCount((count) => count + CHILDREN_PER_SHOW_MORE);

    return (
        <>
            <div
                class={isExpandable ? 'value-row expandable' : 'value-row'}
                style={indent}
                role="treeitem"
                aria-level={depth + 1}
                aria-expanded={isExpandable ? isExpanded : undefined}
                tabIndex={isExpandable ? 0 : undefined}
                onClick={isExpandable ? toggle : undefined}
                onKeyDown={isExpandable ? runOnEnterOrSpace(toggle) : undefined}
            >
                {isExpandable ? (
                    <vscode-icon
                        class="twisty"
                        name={isExpanded ? 'chevron-down' : 'chevron-right'}
                    />
                ) : (
                    <span class="twisty" />
                )}
                <span class="value-name">{name}</span>
                <span class={isLabelKind(value) ? 'value-text label' : 'value-text'}>
                    {inspectedValueText(value, run, pathsById)}
                </span>
                <span class="value-type" title={value.type}>
                    {displayType(run, value.type)}
                </span>
            </div>
            {isExpanded &&
                children
                    .slice(0, shownChildCount)
                    .map((child) => (
                        <ValueRow
                            key={child.name}
                            name={child.name}
                            value={child.value}
                            rowKey={`${rowKey}/${child.name}`}
                            depth={depth + 1}
                            run={run}
                            pathsById={pathsById}
                            expansion={expansion}
                        />
                    ))}
            {isExpanded && hiddenChildCount > 0 && (
                <div
                    class="value-row expandable"
                    style={childIndent}
                    role="button"
                    tabIndex={0}
                    onClick={showMore}
                    onKeyDown={runOnEnterOrSpace(showMore)}
                >
                    <span class="twisty" />
                    <span class="show-more">
                        {`Show ${Math.min(hiddenChildCount, CHILDREN_PER_SHOW_MORE)} more (${hiddenChildCount} hidden)`}
                    </span>
                </div>
            )}
            {isExpanded && unrecordedCount > 0 && (
                <div class="value-row" style={childIndent}>
                    <span class="twisty" />
                    <span class="label">
                        … {unrecordedCount} more {unrecordedCount === 1 ? 'element' : 'elements'}{' '}
                        not recorded
                    </span>
                </div>
            )}
        </>
    );
}

function runOnEnterOrSpace(action: () => void) {
    return (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            action();
        }
    };
}
