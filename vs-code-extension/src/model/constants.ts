/** Names of the contract files in a run directory. */
export const contractFileNames = {
    run: 'run.json',
    trace: 'trace.json',
    tests: 'tests.json',
    results: 'results.json',
} as const;

/** The recording configuration, relative to a workspace folder. */
export const recordingConfigurationRelativePath = '.vscode/auto-debugger.json';
