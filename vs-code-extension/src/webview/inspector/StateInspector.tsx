import { useState } from 'preact/hooks';
import { formatCount } from '../../helpers';
import { callOutcomeKind, thrownException } from '../../model/callOutcome';
import type { RunSummary } from '../../model/run';
import type { RecordedCall } from '../../model/trace';
import { CallOutcome } from '../timeline/CallOutcome';
import { SnapshotColumn } from './SnapshotColumn';
import type { TreeExpansion } from './ValueRow';

interface StateInspectorProps {
    call: RecordedCall;
    run: RunSummary;
}

export function StateInspector({ call, run }: StateInspectorProps) {
    const [toggledRows, setToggledRows] = useState<ReadonlyMap<string, boolean>>(new Map());
    const expansion: TreeExpansion = {
        isExpanded: (rowKey, depth) => toggledRows.get(rowKey) ?? depth === 0,
        toggle: (rowKey, depth) =>
            setToggledRows((current) =>
                new Map(current).set(rowKey, !(current.get(rowKey) ?? depth === 0)),
            ),
    };

    const target = run.targets[call.target];
    const captured = target?.captured ?? [];

    return (
        <section class="inspector">
            <h2>Call {formatCount(call.callIndex)}</h2>
            {run.targets.length > 1 && <code class="inspected-target">{target?.signature}</code>}
            <p class="original-outcome">
                <span>Original outcome:</span>
                <CallOutcome
                    outcome={callOutcomeKind(call)}
                    exception={thrownException(call, run)}
                />
            </p>
            <div class="snapshots">
                <SnapshotColumn
                    title="Entry"
                    snapshot={call.entry}
                    targetId={call.target}
                    captured={captured}
                    run={run}
                    expansion={expansion}
                />
                <SnapshotColumn
                    title="Exit"
                    snapshot={call.exit}
                    targetId={call.target}
                    captured={captured}
                    run={run}
                    expansion={expansion}
                />
            </div>
        </section>
    );
}
