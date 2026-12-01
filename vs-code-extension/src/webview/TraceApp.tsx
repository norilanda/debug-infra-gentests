import { useEffect, useState } from 'preact/hooks';
import type { CallPage, ExtensionToWebviewMessage, OpenedRun } from '../model/tracePanelMessages';
import { OpenedRunView } from './OpenedRunView';
import { vscodeApi } from './vscodeApi';

/**
 * `waiting`: the extension hasn't sent anything yet; `loading`: a run was selected and its trace is being read;
 * `opened`: the run is shown, with `page` the page of calls on screen (none when its trace couldn't be read).
 */
type PanelState =
    | { kind: 'waiting' }
    | { kind: 'loading'; runName: string }
    | { kind: 'opened'; openId: number; run: OpenedRun; page?: CallPage };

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
                        page: message.run.trace.ok ? message.run.trace.firstPage : undefined,
                    });
                    break;
                case 'callPage':
                    setState((current) => {
                        if (current.kind !== 'opened' || current.openId !== message.openId) {
                            return current;
                        }
                        return { ...current, page: message.page };
                    });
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
        case 'opened': {
            const { openId } = state;
            const showPageOfCall = (callIndex: number) =>
                vscodeApi.postMessage({ type: 'showCallPage', openId, callIndex });
            return (
                <OpenedRunView
                    run={state.run}
                    page={state.page}
                    onShowPageOfCall={showPageOfCall}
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
