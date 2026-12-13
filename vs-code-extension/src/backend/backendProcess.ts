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
    /**
     * Aborting kills the process's children too, e.g. the JVMs DiSL starts, so they don't keep its ports busy, and
     * the end comes only once they are gone. On Linux and macOS the process gets its own process group; on Windows its
     * process tree is killed.
     */
    killsWholeProcessGroup?: boolean;
}

/** How long a killed process group may take to end before it gets SIGKILL. */
const processGroupKillGraceMs = 5000;

/** How long to wait after SIGKILL before giving up on a process group that doesn't end. */
const processGroupGiveUpAfterKillMs = 5000;

const processGroupPollMs = 100;

/** The error a signal gets when a process of the group is there, but not ours to signal. */
const notPermittedErrorCode = 'EPERM';

/** Asks the processes to end, so a JVM can run its shutdown hooks. */
const stopSignal: NodeJS.Signals = 'SIGTERM';

/** Ends the processes that didn't end on `stopSignal`; it can't be ignored. */
const forceKillSignal: NodeJS.Signals = 'SIGKILL';

/** Sends nothing, only checks whether a process of the group is still there. */
const existenceCheckSignal = 0;

const taskkillCommand = 'taskkill';

/** Kills the process tree (`/T`) by force (`/F`) on Windows; the process id comes last. */
const taskkillTreeArguments = ['/T', '/F', '/PID'];

/** The arguments of `<backend command> record`, which records the request in `requestFile` into `runDir`. */
export function recordArguments(requestFile: string, runDir: string): string[] {
    return ['record', '--request', requestFile, '--run-dir', runDir];
}

/** The arguments of `<backend command> run-tests` for the tests `testIds` of the run in `runDir`; all tests if empty. */
export function runTestsArguments(runDir: string, testIds: readonly string[]): string[] {
    return ['run-tests', '--run-dir', runDir, ...testIds.flatMap((id) => ['--test', id])];
}

/**
 * The arguments of `<backend command> describe-target` for `line` (counted from 1) of `file`. With `configuration`,
 * the backend reads its own options (e.g. Java source folders) from that configuration of the recording
 * configuration file. `workspaceFolder` is where it proposes options for a configuration that has none, relative to.
 */
export function describeTargetArguments(
    file: string,
    line: number,
    workspaceFolder: string,
    configuration?: { configFile: string; name: string },
): string[] {
    const configurationArgs = configuration
        ? ['--config', configuration.configFile, '--configuration', configuration.name]
        : [];
    return [
        'describe-target',
        '--file',
        file,
        '--line',
        String(line),
        ...configurationArgs,
        '--workspace-folder',
        workspaceFolder,
    ];
}

/**
 * Starts `command` with `args` and resolves when it has ended and all its output was passed on. No shell is used, so
 * each argument arrives as it is, whatever characters it contains. Never rejects.
 */
export function runBackendProcess(
    command: string,
    args: readonly string[],
    { cwd, onOutput, signal, killsWholeProcessGroup = false }: BackendProcessOptions,
): Promise<BackendProcessEnd> {
    return new Promise((resolve) => {
        if (signal?.aborted) {
            resolve({ kind: 'cancelled' });
            return;
        }
        const ownProcessGroup = killsWholeProcessGroup && process.platform !== 'win32';
        /** Set when cancelling kills the process's children too; the end waits for it. */
        let processGroupEnded: Promise<void> | undefined;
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
            child = spawn(command, args, {
                cwd,
                stdio: ['ignore', 'pipe', 'pipe'],
                detached: ownProcessGroup,
            });
        } catch (e) {
            // Some failures throw instead of emitting `error`, e.g. an argument with a NUL character
            resolve({ kind: 'failedToStart', message: (e as Error).message });
            return;
        }
        const kill = () => {
            const pid = child.pid;
            if (pid === undefined || !killsWholeProcessGroup) {
                child.kill();
            } else if (ownProcessGroup) {
                processGroupEnded = stopProcessGroup(pid);
            } else {
                processGroupEnded = killProcessTree(pid, () => child.kill());
            }
        };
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
                // The process's children may outlive it by a moment, e.g. while a JVM shuts down
                if (processGroupEnded) {
                    void processGroupEnded.then(() => end({ kind: 'cancelled' }));
                } else {
                    end({ kind: 'cancelled' });
                }
            } else if (exitCode !== null) {
                end({ kind: 'exited', exitCode });
            } else {
                end({ kind: 'killed', signal: exitSignal ?? 'unknown signal' });
            }
        });
    });
}

/**
 * Sends SIGTERM to the process group, and SIGKILL if it is still there after the grace time. Resolves when the group
 * has ended, or when it still hasn't some time after SIGKILL.
 */
async function stopProcessGroup(processGroupId: number): Promise<void> {
    const startedAt = Date.now();
    signalProcessGroup(processGroupId, stopSignal);
    let sentKill = false;
    // Checked before each signal, so a group id taken over by a new group after this one ended gets none
    while (signalProcessGroup(processGroupId, existenceCheckSignal)) {
        const waitedMs = Date.now() - startedAt;
        if (!sentKill && waitedMs >= processGroupKillGraceMs) {
            signalProcessGroup(processGroupId, forceKillSignal);
            sentKill = true;
        } else if (waitedMs >= processGroupKillGraceMs + processGroupGiveUpAfterKillMs) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, processGroupPollMs));
    }
}

/**
 * Whether the group still has a process; `existenceCheckSignal` only checks. A negative pid sends the signal to the
 * whole group.
 */
function signalProcessGroup(
    processGroupId: number,
    signal: NodeJS.Signals | typeof existenceCheckSignal,
): boolean {
    try {
        process.kill(-processGroupId, signal);
        return true;
    } catch (e) {
        return (e as NodeJS.ErrnoException).code === notPermittedErrorCode;
    }
}

/**
 * Kills the process `pid` and all processes it started (Windows), or calls `fallback` when that fails. Resolves when
 * `taskkill` has finished.
 */
function killProcessTree(pid: number, fallback: () => void): Promise<void> {
    return new Promise((resolve) => {
        const taskkill = spawn(taskkillCommand, [...taskkillTreeArguments, String(pid)], {
            stdio: 'ignore',
            windowsHide: true,
        });
        taskkill.on('error', () => {
            fallback();
            resolve();
        });
        taskkill.on('exit', (code) => {
            if (code !== 0) {
                fallback();
            }
            resolve();
        });
    });
}

/** `command` and `args` as one line for the output channel, with arguments that hold spaces or quotes quoted. */
export function commandLineForDisplay(command: string, args: readonly string[]): string {
    return [command, ...args]
        .map((part) => (part === '' || /[\s"']/.test(part) ? JSON.stringify(part) : part))
        .join(' ');
}
