import type { CallRow } from '../../model/tracePanelMessages';
import { CallOutcome } from './CallOutcome';

export function CallTable({ rows, targets }: { rows: CallRow[]; targets: string[] }) {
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
                {rows.map((row) => (
                    <tr key={row.callIndex}>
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
                            <CallOutcome row={row} />
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
