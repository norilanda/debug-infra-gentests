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

The list of calls scrolls in its own box (drag its bottom edge to resize it). Below it, the panel shows the selected
call: how it ended, and its arguments and fields at entry and at exit, side by side. Objects and arrays open into
their fields and elements, 100 at a time. Rows you open stay open as you step, so you can compare the same values
from call to call. A value that is the same object as another, or a cycle back to an enclosing object, names where
that object is (`→ same object as arg0.next`). Values the backend cut off or didn't record show as `truncated` and
`not recorded`. The Step buttons stay at the top while the panel scrolls.

The tests of the open run are listed in VS Code's **Testing** view, with their last results from `results.json`. The
Run button on a test, a group or the whole list runs those tests again through the backend's `run-tests` command and
shows their new results. The command comes from **Auto Debugger: Backends** (`autoDebugger.backends`), by the run's
`language`; its output goes to the **Auto Debugger** output channel.

The Trace panel shows the same results next to the calls: each row's **Test** column has the state of the test that
repeats the call (passed, failed, could not run, skipped, not run, running) and a Run button, or **No test** when no
test was generated for the call. The selected call's test is also shown above its values, with a **Run Test** button;
the command **Auto Debugger: Run Test for Selected Call** does the same. A test started here runs like one started in
the Testing view, which shows it running and its result. The Run buttons are disabled, with the reason in their
tooltip, while tests are running, while the run is being recorded again or when no backend is set for the run's
language.

### Picking a target to record

**Auto Debugger: Add as Recording Target** (in the editor's right-click menu and the Command Palette) stores the method
at the cursor as a target in the workspace folder's `.vscode/auto-debugger.json`. It saves the file and asks the
backend's `describe-target` command which method it is; the backend comes from **Auto Debugger: Backends** by the
file's language (e.g. `java`). A list then shows the method's arguments, ticked, and the fields of its class, unticked;
the ticked values are the ones recorded at each call. Adding a method that is already a target changes its values.

The file holds a list of named configurations, each with its `language`, its `targets` and a part for the backend
(e.g. `java`), which only the backend reads: `describe-target` gets the file and the configuration's name and takes
its options from there (Java: `source` and `classpath`, paths relative to the workspace folder). It is created with one configuration, named after the
workspace folder, when the first target is added. After that, the command asks which configuration of the file's
language the target goes into; **New Configuration…** at the end of that list asks for a name and adds one. The new configuration copies the
backend part of a configuration of the same language, so the method is looked up and recorded with the same options;
when several have different ones, the command asks which to copy. A configuration's `name` names the folder of its runs, so it must be usable as a
folder name.

A configuration without a backend part (the first one, or a new one with nothing to copy) gets the one the backend
proposes in `describe-target`'s output (`suggestedOptions`), so it can be recorded without editing the file. The Java
backend proposes `source`, the file's source folder, and `jar`, a built jar in the workspace folder that contains the
method's class. The message after adding says what was filled in and what wasn't, e.g. no jar because the program
isn't built yet. A backend part that is there keeps its keys; it only gets the ones it lacks, so a jar built after the
first target was added is filled in when the next one is added.

```json
{
    "configurations": [
        {
            "name": "calc",
            "language": "java",
            "targets": [
                {
                    "signature": "com.example.Calculator.add(int,int)",
                    "displayName": "Calculator.add(int,int)",
                    "file": "src/com/example/Calculator.java",
                    "capture": ["0:int", "1:int"],
                    "captureNames": ["a", "b"]
                }
            ],
            "java": { "source": "src", "classpath": [] }
        }
    ]
}
```

`captureNames` is how the Targets view names each captured value, in the order of `capture`, e.g. `a` or `field total`:
the extension never reads a `captureKey`, and only the backend does. A target without it, e.g. written by hand, shows
how many values it captures.

### The Targets view

The **Targets** view, under Runs, lists the configurations of `.vscode/auto-debugger.json` in the first workspace
folder, each with its language, and their targets, each with the values it captures. It follows the file, also when
it is edited by hand; a file that can't be read is reported in the view and never overwritten.

- **Go to Target** (or a click on the target) opens its `file` at the method, found by its name, parameter types and class among the editor's symbols
  of the file; when the language gives none, e.g. while its extension is still starting, the file opens at the top.
- **Change Captured Values** finds the method the same way, asks `describe-target` again and shows the list of values
  with the stored ones ticked.
- **Remove Target** removes it from the file; its configuration stays, with the backend part.
- **Open Configuration** opens the file at the configuration; in the view's title bar it creates the file when there is
  none.
- **Record** records the configuration (see below).

### Recording

**Auto Debugger: Record** (on a configuration and in the title bar of the Targets view, in the Command Palette and in
the empty Runs view) starts the backend's `record` command for one configuration; without a configuration given, it
asks which one when there are several. It writes the configuration as a request file, with the workspace folder as
`baseDir`, and records into `<output root>/<configuration name>`, which replaces the previous run of that
configuration. A run of it that is open in the Trace panel or the Testing view is closed first.

A notification shows the recording with a **Cancel** button; the backend's output goes to the **Auto Debugger** output
channel. Cancelling stops the backend with all the processes it started (on Linux and macOS it runs in its own process
group; on Windows its process tree is killed) and ends once they are gone, so the next recording can start at once. One recording runs at a time: Record is disabled meanwhile, and the
configuration's row in the Targets view says `recording…`. The run being recorded can't be opened until it finishes;
other runs can still be opened and their tests run.

When the recording ends, the Runs view is refreshed and the new run opens. If the run failed, or the backend refused
before writing `run.json` (e.g. a missing jar or too many targets), an error message gives the reason, with
**Show Output**.

## Layout

| Path               | Content                                                                                                                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/extension.ts` | Entry point, registers views                                                                                                                                                                    |
| `src/settings.ts`  | Reading and saving the extension settings                                                                                                                                                       |
| `src/model/`       | Types for the contract files, the messages between the extension and the Trace webview, short text for recorded values                                                                          |
| `src/runs/`        | Reading the contract files, finding run directories, preparing the active run for the Trace panel (no `vscode` import, unit tested)                                                             |
| `src/backend/`     | Starting the backend's commands (the process part has no `vscode` import, unit tested)                                                                                                          |
| `src/recording/`   | Add as Recording Target, Record and the Targets view's actions: `describe-target` output, `.vscode/auto-debugger.json`, the choice of captured values, the `record` request (unit tested parts) |
| `src/views/`       | Tree views (Runs, Targets) and the Trace panel (extension side)                                                                                                                                 |
| `src/webview/`     | The Trace panel's webview: Preact + VS Code Elements, runs in the browser                                                                                                                       |
| `test/`            | Unit tests (`*.test.ts`), fixtures in `test/fixtures/`                                                                                                                                          |
| `contract/`        | Backend contract: JSON Schemas, examples, `record`, `run-tests` and `describe-target` commands ([README](contract/README.md))                                                                   |
