import { useEffect, useState } from 'preact/hooks';
import type {
    CallOutcomeKind,
    CallPage,
    CallRow,
    ExtensionToWebviewMessage,
    OpenedRun,
} from '../model/tracePanelMessages';
import { vscodeApi } from './vscodeApi';

/** `waiting`: the extension hasn't sent anything yet; `loading`: a run was selected and its trace is being read. */
type PanelState =
    { kind: 'waiting' } | { kind: 'loading'; runName: string } | { kind: 'opened'; run: OpenedRun };

export function TraceApp() {
    const [state, setState] = useState<PanelState>({ kind: 'waiting' });

    useEffect(() => {
        const onMessage = (event: MessageEvent<ExtensionToWebviewMessage>) => {
            const message = event.data;
            switch (message.type) {
                case 'loadingRun':
                    setState({ kind: 'loading', runName: message.runName });
                    break;
                case 'runOpened':
                    setState({ kind: 'opened', run: message.run });
                    break;
            }
        };
        window.addEventListener('message', onMessage);

        vscodeApi.postMessage({ type: 'ready' });
        return () => window.removeEventListener('message', onMessage);
    }, []);

    switch (state.kind) {
        case 'waiting':
            return <LoadingMessage />;
        case 'loading':
            return <LoadingMessage runName={state.runName} />;
        case 'opened':
            return <OpenedRunView run={state.run} />;
    }
}

function LoadingMessage({ runName }: { runName?: string }) {
    return (
        <div class="loading">
            <vscode-progress-ring />
            <span>{runName ? `Reading ${runName}…` : 'Waiting for a run…'}</span>
        </div>
    );
}

function OpenedRunView({ run }: { run: OpenedRun }) {
    return (
        <main>
            <header>
                <h1 title={run.path}>{run.name}</h1>
                <div class="targets">
                    {run.targets.map((signature, targetId) => (
                        <code key={targetId}>{signature}</code>
                    ))}
                </div>
                {run.status === 'failed' && (
                    <p class="failed">The run failed: {run.error ?? 'no reason given'}</p>
                )}
            </header>
            {run.trace.ok ? (
                <section>
                    <h2>
                        Calls <vscode-badge variant="counter">{run.trace.callCount}</vscode-badge>
                    </h2>
                    <ShownCallsNote page={run.trace.firstPage} callCount={run.trace.callCount} />
                    <CallTable rows={run.trace.firstPage.rows} targets={run.targets} />
                </section>
            ) : (
                <p class="problem">{run.trace.reason}</p>
            )}
        </main>
    );
}

/** Says which calls the table shows when it doesn't show all of them. */
function ShownCallsNote({ page, callCount }: { page: CallPage; callCount: number }) {
    if (page.rows.length === callCount) {
        return null;
    }
    const lastCallIndex = page.firstCallIndex + page.rows.length - 1;
    return (
        <p class="note">
            Showing calls {page.firstCallIndex}–{lastCallIndex} of {callCount}.
        </p>
    );
}

function CallTable({ rows, targets }: { rows: CallRow[]; targets: string[] }) {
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
                        <td>{outcomeLabels[row.outcome]}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

const outcomeLabels: Record<CallOutcomeKind, string> = {
    returned: 'Returned',
    threw: 'Threw',
    didNotFinish: 'Did not finish',
    notRecorded: 'Not recorded',
};
