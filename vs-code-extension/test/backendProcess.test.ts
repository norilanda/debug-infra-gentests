import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    describeTargetArguments,
    recordArguments,
    runBackendProcess,
    runTestsArguments,
} from '../src/backend/backendProcess';
import { parseAndValidateDescribeTargetOutput } from '../src/recording/describeTargetOutput';

describe('runTestsArguments', () => {
    it('passes each test id after its own --test', () => {
        expect(runTestsArguments('/runs/a', ['A#x', 'B#y z'])).toEqual([
            'run-tests',
            '--run-dir',
            '/runs/a',
            '--test',
            'A#x',
            '--test',
            'B#y z',
        ]);
    });
});

describe('describeTargetArguments', () => {
    it('passes the file and line, the configuration the backend reads its options from, and the workspace folder', () => {
        expect(
            describeTargetArguments('/w/src/A.java', 12, '/w', {
                configFile: '/w/.vscode/auto-debugger.json',
                name: 'calc',
            }),
        ).toEqual([
            'describe-target',
            '--file',
            '/w/src/A.java',
            '--line',
            '12',
            '--config',
            '/w/.vscode/auto-debugger.json',
            '--configuration',
            'calc',
            '--workspace-folder',
            '/w',
        ]);
        expect(describeTargetArguments('/w/src/A.java', 12, '/w')).toEqual([
            'describe-target',
            '--file',
            '/w/src/A.java',
            '--line',
            '12',
            '--workspace-folder',
            '/w',
        ]);
    });
});

describe('recordArguments', () => {
    it('passes the request file and the run directory', () => {
        expect(recordArguments('/tmp/r/request.json', '/runs/calc')).toEqual([
            'record',
            '--request',
            '/tmp/r/request.json',
            '--run-dir',
            '/runs/calc',
        ]);
    });
});

/** Node itself stands in for the backend, so the tests run on every platform. */
describe('runBackendProcess', () => {
    const cwd = tmpdir();

    function runNodeScript(script: string, args: string[] = [], signal?: AbortSignal) {
        let output = '';
        let stdout = '';
        const end = runBackendProcess(process.execPath, ['-e', script, ...args], {
            cwd,
            onOutput: (text, stream) => {
                output += text;
                if (stream === 'stdout') {
                    stdout += text;
                }
            },
            signal,
        });
        return end.then((result) => ({ result, output, stdout }));
    }

    it('passes on stdout and stderr and the exit code', async () => {
        const { result, output } = await runNodeScript(
            'console.log("out"); console.error("err"); process.exit(3)',
        );
        expect(result).toEqual({ kind: 'exited', exitCode: 3 });
        expect(output).toContain('out');
        expect(output).toContain('err');
    });

    it('tells stdout from stderr, so describe-target output can be parsed while logs go to stderr', async () => {
        const description = readFileSync(
            join(__dirname, '../contract/examples/describe-target/account-withdraw.json'),
            'utf8',
        );
        const { result, stdout } = await runNodeScript(
            'console.error("Resolving types..."); process.stdout.write(process.argv[1]);',
            [description],
        );
        expect(result).toEqual({ kind: 'exited', exitCode: 0 });
        expect(parseAndValidateDescribeTargetOutput(stdout, 0).kind).toBe('description');
    });

    it('passes arguments as they are, without a shell', async () => {
        const { output } = await runNodeScript(
            'console.log(JSON.stringify(process.argv.slice(1)))',
            ['a b', '$HOME', 'x"y'],
        );
        expect(JSON.parse(output)).toEqual(['a b', '$HOME', 'x"y']);
    });

    it('reports a command that cannot be started', async () => {
        const result = await runBackendProcess(join(cwd, 'no-such-backend'), [], {
            cwd,
            onOutput: () => {},
        });
        expect(result.kind).toBe('failedToStart');
    });

    it('reports an argument that spawn refuses instead of rejecting', async () => {
        const { result } = await runNodeScript('', ['a\0b']);
        expect(result.kind).toBe('failedToStart');
    });

    it('kills the process when cancelled', async () => {
        const abort = new AbortController();
        const run = runNodeScript('setInterval(() => {}, 1000)', [], abort.signal);
        setTimeout(() => abort.abort(), 300);
        const { result } = await run;
        expect(result).toEqual({ kind: 'cancelled' });
    });

    // Like DiSL's JVMs, which would keep its ports busy if only the runner were killed
    it('kills the processes the backend started when cancelled with killsWholeProcessGroup', async () => {
        const startsChild = `
                const { spawn } = require('node:child_process');
                const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
                console.log('child ' + child.pid);
                setInterval(() => {}, 1000);`;
        const abort = new AbortController();
        let childPid: number | undefined;
        const end = await runBackendProcess(process.execPath, ['-e', startsChild], {
            cwd,
            onOutput: (text) => {
                const match = /child (\d+)/.exec(text);
                if (match) {
                    childPid = Number(match[1]);
                    abort.abort();
                }
            },
            signal: abort.signal,
            killsWholeProcessGroup: true,
        });
        expect(end).toEqual({ kind: 'cancelled' });
        expect(childPid).toBeDefined();
        // Already gone when the end is reported, so the next recording finds the ports free
        expect(isAlive(childPid!)).toBe(false);
    });
});

function isAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}
