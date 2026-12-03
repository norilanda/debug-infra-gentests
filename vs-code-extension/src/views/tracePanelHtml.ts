import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';

export function traceWebviewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
    const distFileUri = (file: string) =>
        webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', file));

    const nonce = randomBytes(16).toString('hex');
    const csp = [
        "default-src 'none'",
        `style-src ${webview.cspSource}`,
        `font-src ${webview.cspSource}`,
        // Runs only <script> tags carrying this page's random nonce, i.e. our bundle. A script that got into the page
        // some other way (e.g. from a recorded string shown as HTML by mistake) can't know it and doesn't run.
        `script-src 'nonce-${nonce}'`,
    ].join('; ');

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="${csp}">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="stylesheet" href="${distFileUri('webview.css')}">
    <!-- The id lets the icons of @vscode-elements/elements find the codicon font. -->
    <link rel="stylesheet" id="vscode-codicon-stylesheet" href="${distFileUri('codicons/codicon.css')}">
    <title>Trace</title>
</head>
<body>
    <div id="app"></div>
    <script nonce="${nonce}" src="${distFileUri('webview.js')}"></script>
</body>
</html>`;
}
