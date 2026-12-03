import type { OpenedRun, TimelineState } from '../model/tracePanelMessages';
import { CallTimeline } from './timeline/CallTimeline';

interface OpenedRunViewProps {
    run: OpenedRun;
    timeline: TimelineState | undefined;
    onShowPageOfCall: (callIndex: number) => void;
    onSelectCall: (callIndex: number) => void;
    onStep: (delta: number) => void;
}

export function OpenedRunView({
    run,
    timeline,
    onShowPageOfCall,
    onSelectCall,
    onStep,
}: OpenedRunViewProps) {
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
                timeline && (
                    <CallTimeline
                        timeline={timeline}
                        callCount={run.trace.callCount}
                        targets={run.targets}
                        onShowPageOfCall={onShowPageOfCall}
                        onSelectCall={onSelectCall}
                        onStep={onStep}
                    />
                )
            ) : (
                <p class="problem">{run.trace.reason}</p>
            )}
        </main>
    );
}
