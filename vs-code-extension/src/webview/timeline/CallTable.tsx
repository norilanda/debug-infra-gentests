import type { CallRow } from '../../model/tracePanelMessages';
import { CallOutcome } from './CallOutcome';

interface CallTableProps {
    rows: CallRow[];
    targets: string[];
    /** Absent when the trace has no calls; may be a call on another page. */
    selectedCallIndex?: number;
    onSelectCall: (callIndex: number) => void;
}

export function CallTable({ rows, targets, selectedCallIndex, onSelectCall }: CallTableProps) {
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
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}
