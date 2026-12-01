import { CALL_PAGE_SIZE, type CallPage } from '../../model/tracePanelMessages';

interface CallPagerProps {
    page: CallPage;
    callCount: number;
    onShowPageOfCall: (callIndex: number) => void;
}

/** Buttons to move between pages of calls, and the range of calls shown, e.g. "1,500–1,749 of 10,000". */
export function CallPager({ page, callCount, onShowPageOfCall }: CallPagerProps) {
    const firstShown = page.firstCallIndex;
    const lastShown = firstShown + page.rows.length - 1;
    const isFirstPage = firstShown === 0;
    const isLastPage = lastShown >= callCount - 1;
    return (
        <div class="pager">
            <vscode-button secondary disabled={isFirstPage} onClick={() => onShowPageOfCall(0)}>
                First
            </vscode-button>
            <vscode-button
                secondary
                icon="chevron-left"
                disabled={isFirstPage}
                onClick={() => onShowPageOfCall(firstShown - CALL_PAGE_SIZE)}
            >
                Previous
            </vscode-button>
            <span class="range">
                {formatCount(firstShown)}–{formatCount(lastShown)} of {formatCount(callCount)}
            </span>
            <vscode-button
                secondary
                iconAfter="chevron-right"
                disabled={isLastPage}
                onClick={() => onShowPageOfCall(lastShown + 1)}
            >
                Next
            </vscode-button>
            <vscode-button
                secondary
                disabled={isLastPage}
                onClick={() => onShowPageOfCall(callCount - 1)}
            >
                Last
            </vscode-button>
        </div>
    );
}

/** A number with thousands separators, e.g. `10,000`. */
function formatCount(n: number): string {
    return n.toLocaleString('en-US');
}
