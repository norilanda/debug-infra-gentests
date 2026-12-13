import type { RunLoad } from '../runs/runJsonLoader';

/** What the extension does when `record` has exited: open the new run, and say why it failed if it did. */
export type RecordingOutcome =
    { kind: 'runWritten'; failure?: string } | { kind: 'noRun'; failure: string };

/**
 * Decides from the exit code and the run.json this recording wrote: `undefined` when it wrote none. An earlier
 * recording's run.json doesn't count, since a backend that refuses at once leaves the run directory as it was.
 * `stderr` gives the reason when there is no run.json.
 */
export function recordingOutcome(
    exitCode: number,
    writtenRunJson: RunLoad | undefined,
    stderr: string,
): RecordingOutcome {
    const exitCodeText = `the backend ended with exit code ${exitCode}`;
    if (writtenRunJson === undefined) {
        if (exitCode === 0) {
            return { kind: 'noRun', failure: 'the backend ended without writing run.json' };
        }
        return { kind: 'noRun', failure: lastNonEmptyLine(stderr) ?? exitCodeText };
    }
    if (!writtenRunJson.ok) {
        return { kind: 'noRun', failure: writtenRunJson.reason };
    }
    const run = writtenRunJson.run;
    if (run.status === 'failed') {
        return { kind: 'runWritten', failure: run.error ?? 'no reason given' };
    }
    return exitCode === 0 ? { kind: 'runWritten' } : { kind: 'runWritten', failure: exitCodeText };
}

/** A backend that fails ends with its reason; log lines and stack traces may come before it. */
function lastNonEmptyLine(text: string): string | undefined {
    return text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== '')
        .at(-1);
}
