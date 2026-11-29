import type { WebviewToExtensionMessage } from '../model/tracePanelMessages';

interface VsCodeApi {
    postMessage(message: WebviewToExtensionMessage): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

/** The channel to the extension. `acquireVsCodeApi` may be called only once per page load, so it is called here. */
export const vscodeApi: VsCodeApi = acquireVsCodeApi();
