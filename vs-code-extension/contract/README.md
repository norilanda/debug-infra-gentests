# Backend contract (version 1)

How a backend (Java, .NET, …) hands a recorded run to the Auto Debugger extension, and how the extension asks it to run
tests. The protocol is file-based: the backend writes JSON files into a **run directory**, and the extension reads them.
The extension can also start three backend commands: `record`, `run-tests` and `describe-target`.

The JSON shapes are defined by the [JSON Schema](https://json-schema.org/) files in [`schemas/`](schemas/).
This page covers what the schemas can't express: the rules that span files, the command line, and versioning.
[`examples/`](examples/) holds three complete runs that validate against the schemas; `account` records two target
procedures called from several threads. Each run holds the `request.json` it was recorded from. [`examples/describe-target/`](examples/describe-target/) holds outputs of the
`describe-target` command.

| File           | Schema                                                       | Written by                     |
| -------------- | ------------------------------------------------------------ | ------------------------------ |
| `run.json`     | [`run.schema.json`](schemas/run.schema.json)                 | full run                       |
| `trace.json`   | [`trace.schema.json`](schemas/trace.schema.json)             | full run                       |
| `tests.json`   | [`tests.schema.json`](schemas/tests.schema.json)             | full run                       |
| `results.json` | [`results.schema.json`](schemas/results.schema.json)         | full run, updated by run-tests |
| `request.json` | [`request.schema.json`](schemas/request.schema.json)         | record (a copy of the request) |
| —              | [`value.schema.json`](schemas/value.schema.json) (snapshots) | referenced by `trace.json`     |

The output of `describe-target` is not a file: it is printed to stdout, and
[`describe-target.schema.json`](schemas/describe-target.schema.json) defines it.

All files are UTF-8 JSON, indented or compact. The backend writes each file under a temporary name in the run directory
and then renames it, so the extension never reads a half-written file.

## Concepts

- **Run**: one execution of the backend pipeline on one or more target procedures. One run per directory; a directory
  is a run directory when it contains `run.json`.
- **Target**: a procedure whose calls are recorded, listed in `run.json` `targets` with a `targetId` (0, 1, 2, …), its
  `signature` and its `captured` arguments and fields. A run of one procedure has one target. Several targets let one
  run show how calls of different procedures interleave, e.g. two methods that deadlock each other.
- **Call**: one call of a target procedure, with an **entry** snapshot and, if the backend records them, an **exit**
  snapshot and an **outcome** (returned, or threw an exception). `target` names the procedure by its `targetId`.
  `callIndex` numbers the calls of all targets together 0, 1, 2, … in the order they started. A call may also name the
  **thread** that started it (`thread`, a `threadId`); the ending thread isn't recorded.
- **Thread**: listed once in `trace.json` `threads`, with a `threadId` (0, 1, 2, …, meaningful only within the file),
  the language's own id as text (`nativeId`, e.g. `"14"`) and an optional `name`, taken at its first recorded call.
- **Snapshot**: the values of the captured arguments and fields, keyed by `captureId` from the call's target in
  `run.json`. `captureId`s are scoped to their target: `0` of one target and `0` of another are different values.
- **Test**: a generated test, identified by a `testId`, reproducing zero or more calls (`callIndices`). A test
  with no calls is **synthetic**: an input combination that never occurred. The backend chooses the `testId` as any
  string that suits its test framework, e.g. `com.example.DividerTest#testDivide_Scenario1`, and is the only one that
  interprets it: the extension finds the test's result by it and passes it back to `run-tests`. `name`, `group` and
  `location` say how to show the test and where to open it, so the `testId` doesn't have to be readable.
- **Result**: the last execution of a test. A test with no result hasn't been executed yet.

## Value kinds

Every value has a `kind` and a `type` (the language's type name as text, shown as it comes).

| `kind`      | Extra keys                   | Meaning                                                                                                                 |
| ----------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `primitive` | `value`                      | Number, boolean or character. Large integers and NaN / ±Infinity are strings                                            |
| `string`    | `value`                      | A string                                                                                                                |
| `null`      | —                            | A null reference; `type` is the declared type                                                                           |
| `object`    | `fields`, `id`?              | An object with its recorded fields (field name → value)                                                                 |
| `array`     | `elements`, `id`?, `length`? | An array, or a list recorded element by element. `length` is the real size when only the first `elements` were recorded |
| `text`      | `text`, `id`?                | An object recorded only as text, e.g. a library collection through its `toString()`                                     |
| `ref`       | `id`                         | The same object as the `object` / `array` / `text` value with that `id`, elsewhere in the snapshot                      |
| `cycle`     | `id`                         | A reference back to an enclosing `object` / `array` with that `id`                                                      |
| `truncated` | —                            | Cut off by the backend's depth or size limits                                                                           |
| `skipped`   | —                            | Not recorded, e.g. a type the backend doesn't serialize                                                                 |

`id` values are scoped to one snapshot.

### Display names for types

`type` is the full name, e.g. `System.Int32` or `java.util.ArrayList`. A backend can give shorter names for display in
`run.json` `typeNames`, a map from full name to display name:

```json
"typeNames": { "System.Int32": "int", "com.example.Node": "Node" }
```

The UI shows `typeNames[type]` when present, otherwise `type`, and shows the full `type` on hover. The map applies to
every type name in the run: values, `targets[].captured[].type` and exception types in `outcome`. It is optional, and
only types that have a shorter name need an entry. This keeps `trace.json` small: each name is listed once per run,
not on every value.

## Rules across files

A backend must also meet these rules, which the schemas don't check:

1. `trace.json` `calls[i].callIndex` is `i`. Likewise `run.json` `targets[i].targetId` and `trace.json`
   `threads[i].threadId` are `i`.
2. Every call's `target` is a `targetId` in `run.json` `targets`. Every key of the call's snapshots is a `captureId`
   listed in that target's `captured`, where `captureId`s are unique. Every captured identifier of that target should
   appear in every snapshot of the call; a value that couldn't be recorded is written as `skipped`.
3. `recorded.exit: false` in `run.json` → no call has `exit`. `recorded.outcome: false` → no call has `outcome`. Both
   default to `true`, and then every call has both, except that a call that didn't finish has `exit: null` and no
   `outcome`. With `recorded.exit: false`, a missing `outcome` is the only sign that a call didn't finish; with both
   `false`, unfinished calls can't be told apart.
4. A `callIndex` appears in at most one test's `callIndices`, and every one is a valid index into `trace.json`. A call in
   no test has no test.
5. `testId`s are unique within the run and stay the same until the tests are generated again, so running a test
   doesn't change its `testId`. The extension never matches tests of different runs by `testId`.
6. Every `testId` in `results.json` appears in `tests.json`; at most one result per `testId`.
7. `counts` in `run.json`, when present, equals the number of calls and tests.
8. `run.json` `status` covers only the full run's own work: recording the calls and generating the tests. It is written
   even when that fails; `trace.json` / `tests.json` may then be missing or incomplete. Failures while executing tests (e.g. the tests don't compile) are reported in `results.json` only, and
   `run-tests` never changes `run.json`.
9. Every call in `trace.json` has `thread` when the file has `threads`, and none has it otherwise. Each `thread` is a
   `threadId` listed in `threads`.
10. Generating the tests again writes a new run directory, or deletes `results.json` before it writes the new
    `tests.json`. Otherwise a new test that got an old test's `testId` would show the old test's result.
11. A run with `request.json` lists the request's targets in `run.json` `targets`, in the same order and with the same
    `signature`.

`traceMode` is shown in the run summary only; consumers must not change behaviour based on it or on `language`, except
that the extension uses `language` to pick the backend command.

## Command: `record`

```
<backend command> record --request <absolute file> --run-dir <absolute dir>
```

Runs the full pipeline into the run directory: records the calls of the requested targets, then generates and runs the
tests. The extension starts it when the user clicks Record.

**Request.** A JSON file defined by [`request.schema.json`](schemas/request.schema.json): `name` and `language` of the
recording configuration, `targets` (each `signature`, `displayName` and the `captureKey`s to `capture`, exactly as
`describe-target` returned them), `baseDir` and the backend part. The backend part is the key named like the
language, e.g. `java`: an object of the backend's own keys (e.g. how to start the program), which each backend
documents and the extension copies from the recording configuration as it is. Relative paths in it are resolved
against `baseDir`, the workspace folder. The request is one configuration of `.vscode/auto-debugger.json` plus
`schemaVersion` and `baseDir`.

**Run directory.** Created if missing. If it exists, the backend empties it first, but only if it is empty or holds
`run.json` or `request.json` (an earlier run, possibly cancelled). Otherwise it refuses without touching anything, so
a wrong path can't wipe unrelated files. Emptying it also meets rule 10. The first file the backend writes is a copy of
the request as `request.json`, so every run shows how it was made and can be recorded again.

**Targets.** A backend that supports fewer targets than requested (the Java backend: one) refuses with a clear message
and a non-zero exit code before recording anything. The extension doesn't check this itself.

**Exit code** `0` when the full run finished, whatever the test results. Non-zero when it failed. If `run.json` was
written, its `status` and `error` say why (rule 8). Failures before that (a bad request, a directory that isn't a run
directory, too many targets, another recording running, the instrumentation missing) leave no `run.json`; the reason
is on stderr.

**One at a time.** A backend whose recordings can't run at the same time on one machine (Java: the instrumentation
uses fixed ports) refuses a second `record` at once with a clear message instead of waiting. `run-tests` and
`describe-target` may run while a recording runs.

**Cancelling.** The extension stops the whole process group. A cancelled run may leave an incomplete run directory;
the next `record` into it empties it, since it holds `request.json`.

Progress and errors go to stdout / stderr as plain text for the user; the extension doesn't parse them. The extension
starts the command with an argument array (no shell), like `run-tests`.

## Command: `run-tests`

```
<backend command> run-tests --run-dir <absolute run dir> [--test <testId>]…
```

- Without `--test`, runs every test of the run. `--test` may be repeated.
- `--test <testId>` runs exactly the test with that `testId`, not every test whose name contains it or matches it as a
  pattern. Test frameworks often filter by substring or pattern (e.g. Go's `-run`, Jest's `-t`), so the backend
  anchors and escapes the name it passes on.
- If one test crashes the process or hangs, every selected test still gets a fresh result: the crashed test `error`,
  the hung one `timeout`, and tests that couldn't run because of them `error`. For example, the backend runs each test
  in its own process.
- Reads only the run directory. Anything the backend needs for this (e.g. a Java classpath or a .NET assembly path) is
  stored there by the full run, in files of the backend's own choosing that are not part of this contract.
- Updates `results.json`: results of the tests that ran are replaced, results of other tests are kept. If the selected
  tests don't compile, each of them gets an `error` result with the compiler output, and the other tests keep their
  results. A failure of the whole execution (e.g. an unknown `testId`) is written as the top-level `error`, which the
  next execution that doesn't fail as a whole removes.
- **Exit code** `0` when the tests were executed, whatever their results. Non-zero when the backend itself failed (bad
  arguments, missing run directory, compile failure); `results.json` then holds the reason (as above) if it could be
  written.
- Progress and errors go to stdout / stderr as plain text for the user; the extension doesn't parse them.
- Must not need the instrumentation used for recording, so it can run while another analysis is running.

The extension starts the command with an argument array (no shell), so each `testId` arrives as one argument whatever
characters it contains. It waits for the command to exit, then re-reads `results.json`.

## Command: `describe-target`

```
<backend command> describe-target --file <absolute path> --line <line> [--config <absolute path> --configuration <name>]
                                   [--workspace-folder <absolute path>]
```

Tells the extension which procedure is at a place in the source, so the user can pick a target in the editor and the
extension needn't understand the language.

- `--config` and `--configuration` come together or not at all. `--config` is the recording configuration file
  (`.vscode/auto-debugger.json` of the workspace folder) and `--configuration` the `name` of a configuration in it.
  The backend reads what it needs to resolve the file (e.g. Java source folders and classpath) from that
  configuration's backend part, the key named like its language, e.g. `java`. The extension never reads that part,
  so each backend chooses its own keys. Relative paths in it are resolved against the workspace folder, the parent of
  the folder that holds the file. Without these arguments (e.g. before the first configuration exists), the backend
  uses its defaults. A configuration that isn't in the file is a failure of the backend (see the exit codes).
- `--workspace-folder` is the workspace folder the target goes into. The extension always passes it. The backend uses
  it only to propose the backend part of a configuration that has none yet, or the keys it lacks (see
  `suggestedOptions` below): paths in the proposal are relative to it, and the backend looks there for what it needs,
  e.g. a built Java jar. Without it, the parent of the folder that holds `--config` is used, and without either the
  backend proposes nothing.
- `--line` counts from 1. Any line inside the procedure's declaration or body selects it. With nested procedures (e.g.
  a method of a local class), the innermost one is selected. Kinds of procedure the backend can't record at all, such
  as lambdas, are skipped: a line inside a lambda selects the method around it.
- Reads only the given file, the configuration file, and what the backend needs to resolve it (e.g. source folders
  and the classpath), and, to propose a backend part, the workspace folder (e.g. the jars in it). Writes no files.
- Must not need the instrumentation used for recording, so it works while an analysis is running and on machines where
  recording isn't set up.
- Should answer within a few seconds: it runs when the user clicks.

**Output.** stdout holds exactly one JSON document, defined by
[`describe-target.schema.json`](schemas/describe-target.schema.json); progress and logs go to stderr only.

- **Exit code `0`**: a target description: `signature`, `displayName`, `location` (the file and the line where the
  declaration starts) and `capturable`, the values that can be recorded: arguments, then fields of the procedure's
  class, inherited ones included. A static procedure lists only static fields, since its calls have no instance. `typeNames` works as in `run.json`.
  When the configuration has no backend part yet (no `--config`, or a configuration without the key named like its
  language), or its part lacks keys the backend can fill in, the description may also hold `suggestedOptions`, the
  backend part the backend proposes (Java: `source` and `jar`) with only the keys the part lacks, and
  `suggestedOptionsNotes`, what it couldn't fill in and what to do about it. The extension stores `suggestedOptions` as
  the backend part of a configuration that has none, unchanged, or adds its keys to the part there (a key already
  there is kept), and shows the notes. So the user doesn't have to write the backend part by hand to record the first
  target, and a jar built after the first target was added is filled in with the next one.
- **Exit code `1`**: an error document, `{ "schemaVersion": 1, "error": { "kind": …, "message": … } }`. `kind` is
  `noTarget` (the line isn't inside a procedure), `unsupported` (the selected procedure can't be recorded, e.g. it has an
  array parameter in Java, or the line is in a lambda with no procedure around it, such as in a field initializer) or `unresolved` (the backend couldn't work out a type). The extension
  shows `message` to the user, so it says what to do.
- **Any other exit code**, or stdout that isn't such a document, is a failure of the backend: the extension shows
  stderr.

A document with an `error` key is an error document, whatever other keys it has; one without is a target description.
So stdout can be validated on its own, and the exit code must agree: exit code `0` with `error`, or `1` without it,
is a failure of the backend too.

**What the extension passes back.** `signature` is in the backend's own notation, e.g.
`com.example.Account.withdraw(int)`, the same as `run.json` `targets[].signature`. Each capturable value has a
`captureKey`, any string the backend chooses, unique within the description. The extension stores both and passes them
back to the backend later to say which procedure to record and which values to capture. Like `testId`, it never
parses them. `signature` stays the same while the declaration doesn't change, so edits elsewhere in the file keep a
stored target valid.

**Names.** A capturable value's `name` is its name in the source and is shown only in the choice list. Recorded runs
still name arguments as `run.json` says (`arg<position>` when the backend doesn't know the name), so the two can
differ.

The extension starts the command with an argument array (no shell), like `run-tests`.

## Versioning

- Every file, and the output of `describe-target`, has `"schemaVersion": 1`.
- Within version 1, changes are **additive** only: new optional keys, new files. Existing keys keep their meaning, and
  required keys stay required. Readers ignore keys they don't know, so the schemas don't forbid extra keys.
- Anything else (removing or renaming a key, changing a meaning, a new value `kind`) raises `schemaVersion`. The extension
  refuses runs with a newer version than it supports and says so.

## Validating a backend's output

The schemas use JSON Schema draft 2020-12, so any validator that supports it works, e.g.
[Ajv](https://ajv.js.org/) (JavaScript), [networknt json-schema-validator](https://github.com/networknt/json-schema-validator)
(Java) or [JsonSchema.Net](https://docs.json-everything.net/schema/basics/) (.NET).

Each schema's `$id` is a URN, `urn:auto-debugger:contract:v1:<file>` (e.g. `urn:auto-debugger:contract:v1:trace`). It
names the schema and can't be downloaded, so register all the files in `schemas/` with the validator before validating:
`trace.schema.json` refers to `urn:auto-debugger:contract:v1:value`. The extension's unit tests ([`test/contract.test.ts`](../test/contract.test.ts))
validate the examples, including the requests and the `describe-target` outputs, with Ajv in strict mode.
