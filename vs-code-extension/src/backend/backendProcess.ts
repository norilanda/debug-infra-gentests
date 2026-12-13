import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';

export type BackendProcessEnd =
    | { kind: 'exited'; exitCode: number }
    /** Ended by a signal it didn't handle, e.g. killed from outside. */
    | { kind: 'killed'; signal: string }
    | { kind: 'cancelled' }
    | { kind: 'failedToStart'; message: string };

export interface BackendProcessOptions {
    cwd: string;
    /** Called with each piece of stdout and stderr text as it arrives. */
    onOutput: (text: string, stream: 'stdout' | 'stderr') => void;
    /** Aborting it kills the process. */
    signal?: AbortSignal;
}

/** The arguments of `<backend command> run-tests` for the tests `testIds` of the run in `runDir`; all tests if empty. */
export function runTestsArguments(runDir: string, testIds: readonly string[]): string[] {
    return ['run-tests', '--run-dir', runDir, ...testIds.flatMap((id) => ['--test', id])];
}

/**
 * The arguments of `<backend command> describe-target` for `line` (counted from 1) of `file`. With `configuration`,
 * the backend reads its own options (e.g. Java source folders) from that configuration of the recording
 * configuration file.
 */
export function describeTargetArguments(
    file: string,
    line: number,
    configuration?: { configFile: string; name: string },
): string[] {
    const configurationArgs = configuration
        ? ['--config', configuration.configFile, '--configuration', configuration.name]
        : [];
    return ['describe-target', '--file', file, '--line', String(line), ...configurationArgs];
}

/**
 * Starts `command` with `args` and resolves when it has ended and all its output was passed on. No shell is used, so
 * each argument arrives as it is, whatever characters it contains. Never rejects.
 */
export function runBackendProcess(
    command: string,
    args: readonly string[],
    { cwd, onOutput, signal }: BackendProcessOptions,
): Promise<BackendProcessEnd> {
    return new Promise((resolve) => {
        if (signal?.aborted) {
            resolve({ kind: 'cancelled' });
            return;
        }
        let ended = false;
        const end = (result: BackendProcessEnd) => {
            if (!ended) {
                ended = true;
                signal?.removeEventListener('abort', kill);
                resolve(result);
            }
        };

        let child: ChildProcessByStdio<null, Readable, Readable>;
        try {
            child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) {
            // Some failures throw instead of emitting `error`, e.g. an argument with a NUL character
            resolve({ kind: 'failedToStart', message: (e as Error).message });
            return;
        }
        const kill = () => child.kill();
        signal?.addEventListener('abort', kill);

        child.stdout.setEncoding('utf8').on('data', (text: string) => onOutput(text, 'stdout'));
        child.stderr.setEncoding('utf8').on('data', (text: string) => onOutput(text, 'stderr'));
        child.on('error', (e) => {
            // A started process can also report an error, e.g. when killing it fails; `close` still follows then
            if (child.pid === undefined) {
                end({ kind: 'failedToStart', message: e.message });
            }
        });
        // `close`, not `exit`: it comes after the last output
        child.on('close', (exitCode, exitSignal) => {
            if (signal?.aborted) {
                end({ kind: 'cancelled' });
            } else if (exitCode !== null) {
                end({ kind: 'exited', exitCode });
            } else {
                end({ kind: 'killed', signal: exitSignal ?? 'unknown signal' });
            }
        });
    });
}

/** `command` and `args` as one line for the output channel, with arguments that hold spaces or quotes quoted. */
export function commandLineForDisplay(command: string, args: readonly string[]): string {
    return [command, ...args]
        .map((part) => (part === '' || /[\s"']/.test(part) ? JSON.stringify(part) : part))
        .join(' ');
}
