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
}

/** Fewer rows than this fit on one screen, so a second pager below them isn't needed. */
const MIN_ROWS_FOR_BOTTOM_PAGER = 20;

/**
 * The timeline: the Step and Move to Call controls, and the calls of the shown page with page controls above and
 * below when there is more than one page.
 */
export function CallTimeline({
    timeline,
    callCount,
    targets,
    onShowPageOfCall,
    onSelectCall,
    onStep,
}: CallTimelineProps) {
    const { page, selectedCallIndex } = timeline;
    const sectionRef = useRef<HTMLElement>(null);
    const isFirstRender = useRef(true);

    // A new page starts at its first call: after the bottom pager the view would otherwise stay at the end of the list.
    useEffect(() => {
        if (isFirstRender.current) {
            isFirstRender.current = false;
            return;
        }
        const section = sectionRef.current;
        if (section && section.getBoundingClientRect().top < 0) {
            section.scrollIntoView({ block: 'start' });
        }
    }, [page.firstCallIndex]);

    useEffect(() => {
        const section = sectionRef.current;
        const row = section?.querySelector(`tr[data-call-index="${selectedCallIndex}"]`);
        if (!section || !row) {
            return;
        }
        row.scrollIntoView({ block: 'nearest' });

        const stepperBottom =
            section.querySelector('.stepper')?.getBoundingClientRect().bottom ?? 0;
        const rowHiddenBy = stepperBottom - row.getBoundingClientRect().top;
        if (rowHiddenBy > 0) {
            window.scrollBy(0, -rowHiddenBy);
        }
    }, [page.firstCallIndex, selectedCallIndex]);

    const pager = callCount > CALL_PAGE_SIZE && (
        <CallPager page={page} callCount={callCount} onShowPageOfCall={onShowPageOfCall} />
    );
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
            {pager}
            <CallTable
                rows={page.rows}
                targets={targets}
                selectedCallIndex={selectedCallIndex}
                onSelectCall={onSelectCall}
            />
            {page.rows.length >= MIN_ROWS_FOR_BOTTOM_PAGER && pager}
        </section>
    );
}
