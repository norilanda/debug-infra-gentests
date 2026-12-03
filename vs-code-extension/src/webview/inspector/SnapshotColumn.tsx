import { useMemo } from 'preact/hooks';
import { objectPathsById } from '../../model/inspectedValues';
import type { CapturedIdentifier, RunSummary } from '../../model/run';
import type { Snapshot } from '../../model/trace';
import { type TreeExpansion, ValueRow } from './ValueRow';

interface SnapshotColumnProps {
    title: string;
    /** `null`: the call didn't finish; `undefined`: the backend doesn't record this snapshot. */
    snapshot: Snapshot | null | undefined;
    targetId: number;
    captured: CapturedIdentifier[];
    run: RunSummary;
    expansion: TreeExpansion;
}

export function SnapshotColumn({
    title,
    snapshot,
    targetId,
    captured,
    run,
    expansion,
}: SnapshotColumnProps) {
    const pathsById = useMemo(
        () => (snapshot ? objectPathsById(snapshot, captured) : new Map<number, string>()),
        [snapshot, captured],
    );

    let content;
    if (snapshot === null) {
        content = <p class="no-snapshot">The call did not finish, so it has no exit state.</p>;
    } else if (snapshot === undefined) {
        content = <p class="no-snapshot">Exit state not recorded by this backend.</p>;
    } else if (captured.length === 0) {
        content = <p class="no-snapshot">Nothing was captured for this target.</p>;
    } else {
        const section = (heading: string, identifiers: CapturedIdentifier[]) =>
            identifiers.length > 0 && (
                <>
                    <h4>{heading}</h4>
                    <div role="tree" aria-label={`${title} ${heading.toLowerCase()}`}>
                        {identifiers.map((identifier) => (
                            <ValueRow
                                key={identifier.captureId}
                                name={identifier.name}
                                value={snapshot[String(identifier.captureId)]}
                                rowKey={`${targetId}/${identifier.captureId}`}
                                depth={0}
                                run={run}
                                pathsById={pathsById}
                                expansion={expansion}
                            />
                        ))}
                    </div>
                </>
            );
        content = (
            <>
                {section(
                    'Arguments',
                    captured.filter((c) => c.kind === 'argument'),
                )}
                {section(
                    'Fields',
                    captured.filter((c) => c.kind === 'field'),
                )}
            </>
        );
    }

    return (
        <div class="snapshot">
            <h3>{title}</h3>
            {content}
        </div>
    );
}
