import type { CallRow, TimelineTests } from '../../model/tracePanelMessages';
import { CallOutcome } from './CallOutcome';
import { CallTestStatus } from './CallTestStatus';

interface CallTableProps {
    rows: CallRow[];
    targets: string[];
    /** Absent when the trace has no calls; may be a call on another page. */
    selectedCallIndex?: number;
    /** Absent when the run's tests aren't known: then the Test column is hidden. */
    tests?: TimelineTests;
    onSelectCall: (callIndex: number) => void;
    onRunTestOfCall: (callIndex: number) => void;
}

export function CallTable({
    rows,
    targets,
    selectedCallIndex,
    tests,
    onSelectCall,
    onRunTestOfCall,
}: CallTableProps) {
    if (rows.length === 0) {
        return <p>The trace has no calls.</p>;
    }

    const showTargetColumn = targets.length > 1;
    return (
        <table class="calls">
            <thead>
                <tr>
                    <th>#</th>
                    {showTargetColumn && <th>Target</th>}
                    <th>Arguments</th>
                    <th>Outcome</th>
                    {tests && <th>Test</th>}
                </tr>
            </thead>
            <tbody>
                {rows.map((row) => {
                    const isSelected = row.callIndex === selectedCallIndex;
                    return (
                        <tr
                            key={row.callIndex}
                            data-call-index={row.callIndex}
                            class={isSelected ? 'selected' : undefined}
                            aria-selected={isSelected}
                            onClick={() => onSelectCall(row.callIndex)}
                        >
                            <td class="index">{row.callIndex}</td>
                            {showTargetColumn && (
                                <td>
                                    <code>{targets[row.target]}</code>
                                </td>
                            )}
                            <td class="arguments">
                                <code>{row.argumentSummary}</code>
                            </td>
                            <td>
                                <CallOutcome outcome={row.outcome} exception={row.exception} />
                            </td>
                            {tests && (
                                <td>
                                    <span class="call-test">
                                        <CallTestStatus test={row.test} />
                                        {row.test && (
                                            <RunTestAction
                                                cannotRunReason={tests.cannotRunReason}
                                                onRun={() => onRunTestOfCall(row.callIndex)}
                                            />
                                        )}
                                    </span>
                                </td>
                            )}
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}

/** The row's Run Test button; a dimmed icon with the reason as its tooltip when tests can't be run now. */
function RunTestAction({
    cannotRunReason,
    onRun,
}: {
    cannotRunReason: string | undefined;
    onRun: () => void;
}) {
    if (cannotRunReason) {
        return <vscode-icon class="run-test disabled" name="play" title={cannotRunReason} />;
    }
    return (
        <vscode-icon
            class="run-test"
            name="play"
            actionIcon
            label="Run Test"
            title="Run Test"
            onClick={(e: MouseEvent) => {
                // Running the test of a call shouldn't also select it
                e.stopPropagation();
                onRun();
            }}
        />
    );
}
