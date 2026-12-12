import type { OpenedRun, TimelineState } from '../model/tracePanelMessages';
import { StateInspector } from './inspector/StateInspector';
import { CallTimeline } from './timeline/CallTimeline';

interface OpenedRunViewProps {
    run: OpenedRun;
    timeline: TimelineState | undefined;
    onShowPageOfCall: (callIndex: number) => void;
    onSelectCall: (callIndex: number) => void;
    onStep: (delta: number) => void;
    onRunTestOfCall: (callIndex: number) => void;
}

export function OpenedRunView({
    run,
    timeline,
    onShowPageOfCall,
    onSelectCall,
    onStep,
    onRunTestOfCall,
}: OpenedRunViewProps) {
    const { summary } = run;
    const targetSignatures = summary.targets.map((t) => t.signature);

    return (
        <main>
            <header>
                <h1 title={run.path}>{run.name}</h1>
                <div class="targets">
                    {targetSignatures.map((signature, targetId) => (
                        <code key={targetId}>{signature}</code>
                    ))}
                </div>
                {summary.status === 'failed' && (
                    <p class="failed">The run failed: {summary.error ?? 'no reason given'}</p>
                )}
            </header>
            {run.trace.ok ? (
                timeline && (
                    <>
                        <CallTimeline
                            timeline={timeline}
                            callCount={run.trace.callCount}
                            targets={targetSignatures}
                            onShowPageOfCall={onShowPageOfCall}
                            onSelectCall={onSelectCall}
                            onStep={onStep}
                            onRunTestOfCall={onRunTestOfCall}
                        />
                        {timeline.selectedCall && (
                            <StateInspector
                                call={timeline.selectedCall}
                                run={summary}
                                tests={timeline.tests}
                                onRunTestOfCall={onRunTestOfCall}
                            />
                        )}
                    </>
                )
            ) : (
                <p class="problem">{run.trace.reason}</p>
            )}
        </main>
    );
}
