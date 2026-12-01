import type { CallPage, OpenedRun } from '../model/tracePanelMessages';
import { CallTimeline } from './timeline/CallTimeline';

interface OpenedRunViewProps {
    run: OpenedRun;
    page: CallPage | undefined;
    /** Asks the extension for the page that holds this call. */
    onShowPageOfCall: (callIndex: number) => void;
}

export function OpenedRunView({ run, page, onShowPageOfCall }: OpenedRunViewProps) {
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
                page && (
                    <CallTimeline
                        page={page}
                        callCount={run.trace.callCount}
                        targets={run.targets}
                        onShowPageOfCall={onShowPageOfCall}
                    />
                )
            ) : (
                <p class="problem">{run.trace.reason}</p>
            )}
        </main>
    );
}
