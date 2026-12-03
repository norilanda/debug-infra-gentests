# Auto Debugger (VS Code extension)

Lets the user pick a run of [`auto-debugger`](../Java/auto-debugger/README.md), step forward or backward through the
recorded calls of the target procedure, and run the test generated for a call.

## Develop

Requires Node.js 20+.

```bash
npm install
npm run build       # bundle dist/extension.js and the webview (dist/webview.js, .css) with esbuild; copy the codicons
npm run watch       # rebuild on change
npm run typecheck   # tsc, no emit (extension, then webview with src/webview/tsconfig.json)
npm run lint        # eslint
npm run format      # prettier, rewrites files (format:check only reports)
npm test            # vitest unit tests (code that doesn't import `vscode`)
```

To try it, open this folder in VS Code and press F5 (**Run Extension**). It builds and opens an Extension Development
Host window.

In the new window, set **Auto Debugger: Output Root** (`autoDebugger.outputRoot`) to the folder that holds the run
directories, e.g. `Java/auto-debugger/demo/output`, or use the folder button in the Runs view.
Selecting a run opens its recorded calls in the **Trace** panel; the Open Trace button on a run reopens a closed panel.
The panel lists the calls 250 at a time, each with its index, its arguments at entry and how it ended (returned,
threw, did not finish).

One call is selected at a time; opening a run selects call 0. Click a row to select it, or use **Step Back** /
**Step Forward** and the **Move to Call** field in the panel. Stepping and moving to a call load the page of the call
they select; moving between pages with the pager keeps the selection. The same actions are commands in the Command
Palette, with default keys that work while the Trace panel has the focus (change them in **Keyboard Shortcuts**):

| Command                        | Key        |
| ------------------------------ | ---------- |
| Auto Debugger: Step Back       | `Alt+Up`   |
| Auto Debugger: Step Forward    | `Alt+Down` |
| Auto Debugger: Move to Call... | `Ctrl+G`   |

The keys avoid the debugger's step keys (`F10`, `F11`) and VS Code's back / forward (`Alt+Left`, `Alt+Right`).
`Ctrl+G` is Go to Line in an editor; in the Trace panel it goes to a call.

## Layout

| Path               | Content                                                                                                                             |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `src/extension.ts` | Entry point, registers views                                                                                                        |
| `src/settings.ts`  | Reading and saving the extension settings                                                                                           |
| `src/model/`       | Types for the contract files, the messages between the extension and the Trace webview, short text for recorded values              |
| `src/runs/`        | Reading the contract files, finding run directories, preparing the active run for the Trace panel (no `vscode` import, unit tested) |
| `src/views/`       | Tree views (Runs) and the Trace panel (extension side)                                                                              |
| `src/webview/`     | The Trace panel's webview: Preact + VS Code Elements, runs in the browser                                                           |
| `test/`            | Unit tests (`*.test.ts`), fixtures in `test/fixtures/`                                                                              |
| `contract/`        | Backend contract: JSON Schemas, examples, `run-tests` command ([README](contract/README.md))                                        |
