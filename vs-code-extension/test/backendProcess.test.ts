import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBackendProcess, runTestsArguments } from '../src/backend/backendProcess';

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

/** Node itself stands in for the backend, so the tests run on every platform. */
describe('runBackendProcess', () => {
    const cwd = tmpdir();

    function runNodeScript(script: string, args: string[] = [], signal?: AbortSignal) {
        let output = '';
        const end = runBackendProcess(process.execPath, ['-e', script, ...args], {
            cwd,
            onOutput: (text) => (output += text),
            signal,
        });
        return end.then((result) => ({ result, output }));
    }

    it('passes on stdout and stderr and the exit code', async () => {
        const { result, output } = await runNodeScript(
            'console.log("out"); console.error("err"); process.exit(3)',
        );
        expect(result).toEqual({ kind: 'exited', exitCode: 3 });
        expect(output).toContain('out');
        expect(output).toContain('err');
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
});
