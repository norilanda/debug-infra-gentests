/**
 * Types for `.vscode/auto-debugger.json`. The extension reads `name`, `language` and `targets`; the backend's part
 * (e.g. `java`) and any other key are kept as they are when the file is written back.
 */

export interface RecordingTarget {
    signature: string;
    displayName?: string;
    /** Relative to the workspace folder, with `/` separators. */
    file?: string;
    /** `captureKey`s from describe-target. */
    capture: string[];
    [otherKey: string]: unknown;
}

export interface RecordingConfiguration {
    /** Names the run folder `<outputRoot>/<name>`, so it must be usable as a folder name. */
    name: string;
    language: string;
    targets: RecordingTarget[];
    [backendOrOtherKey: string]: unknown;
}

export interface RecordingConfigurationFile {
    configurations: RecordingConfiguration[];
    [otherKey: string]: unknown;
}
