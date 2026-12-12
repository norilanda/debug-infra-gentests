import { useEffect, useRef } from 'preact/hooks';
import { CALL_PAGE_SIZE, type TimelineState } from '../../model/tracePanelMessages';
import { CallPager } from './CallPager';
import { CallStepper } from './CallStepper';
import { CallTable } from './CallTable';

interface CallTimelineProps {
    timeline: TimelineState;
    callCount: number;
    targets: string[];
    onShowPageOfCall: (callIndex: number) => void;
    onSelectCall: (callIndex: number) => void;
    onStep: (delta: number) => void;
    onRunTestOfCall: (callIndex: number) => void;
}

/** The timeline: step and page controls, and the page's calls in a scroll box, so the inspector below stays in view. */
export function CallTimeline({
    timeline,
    callCount,
    targets,
    onShowPageOfCall,
    onSelectCall,
    onStep,
    onRunTestOfCall,
}: CallTimelineProps) {
    const { page, selectedCall, tests } = timeline;
    const selectedCallIndex = selectedCall?.callIndex;
    const sectionRef = useRef<HTMLElement>(null);
    const callListRef = useRef<HTMLDivElement>(null);

    // A new page starts at its first call, not at the previous page's scroll position.
    useEffect(() => {
        if (callListRef.current) {
            callListRef.current.scrollTop = 0;
        }
    }, [page.firstCallIndex]);

    useEffect(() => {
        const callList = callListRef.current;
        const row = callList?.querySelector(`tr[data-call-index="${selectedCallIndex}"]`);
        if (!callList || !row) {
            return;
        }
        const listTop = callList.getBoundingClientRect().top + callList.clientTop;
        const headerBottom = listTop + (callList.querySelector('thead')?.offsetHeight ?? 0);
        const stepperBottom =
            sectionRef.current?.querySelector('.stepper')?.getBoundingClientRect().bottom ?? 0;

        const visibleTop = Math.max(headerBottom, stepperBottom);
        const visibleBottom = Math.min(listTop + callList.clientHeight, window.innerHeight);
        const rowBox = row.getBoundingClientRect();

        if (visibleBottom - visibleTop < rowBox.height) {
            return;
        }
        if (rowBox.top < visibleTop) {
            callList.scrollTop -= visibleTop - rowBox.top;
        } else if (rowBox.bottom > visibleBottom) {
            callList.scrollTop += rowBox.bottom - visibleBottom;
        }
    }, [page.firstCallIndex, selectedCallIndex]);

    return (
        <section ref={sectionRef}>
            <h2>
                Calls <vscode-badge variant="counter">{callCount}</vscode-badge>
            </h2>
            {selectedCallIndex !== undefined && (
                <CallStepper
                    selectedCallIndex={selectedCallIndex}
                    callCount={callCount}
                    onSelectCall={onSelectCall}
                    onStep={onStep}
                />
            )}
            {callCount > CALL_PAGE_SIZE && (
                <CallPager page={page} callCount={callCount} onShowPageOfCall={onShowPageOfCall} />
            )}
            <div class="call-list" ref={callListRef}>
                <CallTable
                    rows={page.rows}
                    targets={targets}
                    selectedCallIndex={selectedCallIndex}
                    tests={tests}
                    onSelectCall={onSelectCall}
                    onRunTestOfCall={onRunTestOfCall}
                />
            </div>
        </section>
    );
}
