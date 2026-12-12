import { useEffect, useState } from 'preact/hooks';
import type {
    ExtensionToWebviewMessage,
    OpenedRun,
    TimelineState,
} from '../model/tracePanelMessages';
import { OpenedRunView } from './OpenedRunView';
import { vscodeApi } from './vscodeApi';

/**
 * `waiting`: the extension hasn't sent anything yet; `loading`: a run was selected and its trace is being read;
 * `opened`: the run is shown, with `timeline` the page of calls on screen and the selected call (none when its trace
 * couldn't be read).
 */
type PanelState =
    | { kind: 'waiting' }
    | { kind: 'loading'; runName: string }
    | { kind: 'opened'; openId: number; run: OpenedRun; timeline?: TimelineState };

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
                    setState({
                        kind: 'opened',
                        openId: message.openId,
                        run: message.run,
                        timeline: message.timeline,
                    });
                    break;
                case 'timelineChanged':
                    setState((current) => {
                        if (current.kind !== 'opened' || current.openId !== message.openId) {
                            return current;
                        }
                        return { ...current, timeline: message.timeline };
                    });
                    break;
            }
        };
        // The keyboard shortcuts for stepping and moving to a call work only while the panel has the focus.
        const onFocus = () => vscodeApi.postMessage({ type: 'focusChanged', focused: true });
        const onBlur = () => vscodeApi.postMessage({ type: 'focusChanged', focused: false });

        window.addEventListener('message', onMessage);
        window.addEventListener('focus', onFocus);
        window.addEventListener('blur', onBlur);

        vscodeApi.postMessage({ type: 'ready' });
        if (document.hasFocus()) {
            onFocus();
        }

        return () => {
            window.removeEventListener('message', onMessage);
            window.removeEventListener('focus', onFocus);
            window.removeEventListener('blur', onBlur);
        };
    }, []);

    switch (state.kind) {
        case 'waiting':
            return <LoadingMessage />;
        case 'loading':
            return <LoadingMessage runName={state.runName} />;
        case 'opened': {
            const { openId } = state;
            const showPageOfCall = (callIndex: number) =>
                vscodeApi.postMessage({ type: 'showCallPage', openId, callIndex });
            const selectCall = (callIndex: number) =>
                vscodeApi.postMessage({ type: 'selectCall', openId, callIndex });
            const stepCall = (delta: number) =>
                vscodeApi.postMessage({ type: 'stepCall', openId, delta });
            const runTestOfCall = (callIndex: number) =>
                vscodeApi.postMessage({ type: 'runTestOfCall', openId, callIndex });
            return (
                <OpenedRunView
                    key={openId}
                    run={state.run}
                    timeline={state.timeline}
                    onShowPageOfCall={showPageOfCall}
                    onSelectCall={selectCall}
                    onStep={stepCall}
                    onRunTestOfCall={runTestOfCall}
                />
            );
        }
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
