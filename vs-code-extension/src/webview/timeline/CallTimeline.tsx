import { useEffect, useRef } from 'preact/hooks';
import { CALL_PAGE_SIZE, type CallPage } from '../../model/tracePanelMessages';
import { CallPager } from './CallPager';
import { CallTable } from './CallTable';

interface CallTimelineProps {
    page: CallPage;
    callCount: number;
    targets: string[];
    onShowPageOfCall: (callIndex: number) => void;
}

/** Fewer rows than this fit on one screen, so a second pager below them isn't needed. */
const MIN_ROWS_FOR_BOTTOM_PAGER = 20;

/** The timeline: the calls of the shown page, with page controls above and below when there is more than one page. */
export function CallTimeline({ page, callCount, targets, onShowPageOfCall }: CallTimelineProps) {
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

    const pager = callCount > CALL_PAGE_SIZE && (
        <CallPager page={page} callCount={callCount} onShowPageOfCall={onShowPageOfCall} />
    );
    return (
        <section ref={sectionRef}>
            <h2>
                Calls <vscode-badge variant="counter">{callCount}</vscode-badge>
            </h2>
            {pager}
            <CallTable rows={page.rows} targets={targets} />
            {page.rows.length >= MIN_ROWS_FOR_BOTTOM_PAGER && pager}
        </section>
    );
}
