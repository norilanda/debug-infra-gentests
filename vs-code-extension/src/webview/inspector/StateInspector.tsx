import { useState } from 'preact/hooks';
import { formatCount } from '../../helpers';
import { callOutcomeKind, thrownException } from '../../model/callOutcome';
import type { RunSummary } from '../../model/run';
import type { RecordedCall } from '../../model/trace';
import type { TimelineTests } from '../../model/tracePanelMessages';
import { CallOutcome } from '../timeline/CallOutcome';
import { CallTestStatus, NO_TEST_TOOLTIP } from '../timeline/CallTestStatus';
import { SnapshotColumn } from './SnapshotColumn';
import type { TreeExpansion } from './ValueRow';

interface StateInspectorProps {
    call: RecordedCall;
    run: RunSummary;
    /** Absent when the run's tests aren't known: then the call's test isn't shown. */
    tests?: TimelineTests;
    onRunTestOfCall: (callIndex: number) => void;
}

export function StateInspector({ call, run, tests, onRunTestOfCall }: StateInspectorProps) {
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
            <h2>
                Call {formatCount(call.callIndex)}
                {tests && (
                    // A disabled button ignores the mouse, so the tooltip with the reason is on this span
                    <span
                        class="run-selected-test"
                        title={tests.selectedCallTest ? tests.cannotRunReason : NO_TEST_TOOLTIP}
                    >
                        <vscode-button
                            secondary
                            icon="play"
                            disabled={
                                !tests.selectedCallTest || tests.cannotRunReason !== undefined
                            }
                            onClick={() => onRunTestOfCall(call.callIndex)}
                        >
                            Run Test
                        </vscode-button>
                    </span>
                )}
            </h2>
            {run.targets.length > 1 && <code class="inspected-target">{target?.signature}</code>}
            <p class="original-outcome">
                <span>Original outcome:</span>
                <CallOutcome
                    outcome={callOutcomeKind(call)}
                    exception={thrownException(call, run)}
                />
            </p>
            {tests && (
                <p class="selected-call-test">
                    <span>Test:</span>
                    <CallTestStatus test={tests.selectedCallTest} />
                    {tests.selectedCallTest && (
                        <code class="test-name">{tests.selectedCallTest.name}</code>
                    )}
                </p>
            )}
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
