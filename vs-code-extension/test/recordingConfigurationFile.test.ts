import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RecordingConfigurationFile } from '../src/model/recordingConfiguration';
import {
    addOrReplaceTarget,
    folderNameProblem,
    newConfigurationName,
    parseAndValidateRecordingConfigurationFile,
    readRecordingConfigurationFile,
    withConfiguration,
    writeRecordingConfigurationFile,
} from '../src/recording/recordingConfigurationFile';

const addTarget = {
    signature: 'com.example.Calculator.add(int,int)',
    displayName: 'Calculator.add(int, int)',
    file: 'src/com/example/Calculator.java',
    capture: ['0:int', '1:int'],
};

const calc = {
    name: 'calc',
    language: 'java',
    targets: [addTarget],
    java: { jar: 'build/libs/calc.jar', source: 'src' },
};

function reason(file: unknown): string | undefined {
    const parsed = parseAndValidateRecordingConfigurationFile(JSON.stringify(file));
    return parsed.ok ? undefined : parsed.reason;
}

describe('parseAndValidateRecordingConfigurationFile', () => {
    it('reads configurations and keeps the backend part and unknown keys', () => {
        const parsed = parseAndValidateRecordingConfigurationFile(
            JSON.stringify({ configurations: [calc], comment: 'mine' }),
        );
        expect(parsed).toEqual({ ok: true, file: { configurations: [calc], comment: 'mine' } });
    });

    it('reads a file without configurations as an empty list', () => {
        expect(parseAndValidateRecordingConfigurationFile('{}')).toEqual({
            ok: true,
            file: { configurations: [] },
        });
    });

    it('refuses invalid JSON', () => {
        const parsed = parseAndValidateRecordingConfigurationFile('{ "configurations": [ ');
        expect(parsed.ok).toBe(false);
        expect(!parsed.ok && parsed.reason).toMatch(/^auto-debugger\.json is not valid JSON/);
    });

    it('refuses a name that cannot be a folder name, saying which configuration', () => {
        expect(reason({ configurations: [calc, { ...calc, name: 'a/b' }] })).toBe(
            'Configuration 2 in auto-debugger.json: the name "a/b" can\'t be used as a folder name for its runs: it contains "/"',
        );
    });

    it('refuses two names that differ only in case, since their runs would share a folder', () => {
        expect(reason({ configurations: [calc, { ...calc, name: 'Calc' }] })).toBe(
            'Configuration 2 in auto-debugger.json: the name "Calc" is used by another configuration too (upper and lower case count as the same)',
        );
    });

    it.each([
        [{ ...calc, language: '' }, '"language" of "calc" is missing or empty'],
        [{ name: 'calc', language: 'java' }, '"targets" of "calc" is missing or not a list'],
        [
            { ...calc, targets: [{ signature: 's', capture: [0] }] },
            'target 1 of "calc" needs a "signature" and a "capture" list of strings',
        ],
    ])('names what is wrong with a configuration', (configuration, problem) => {
        expect(reason({ configurations: [configuration] })).toBe(
            `Configuration 1 in auto-debugger.json: ${problem}`,
        );
    });
});

describe('folderNameProblem', () => {
    it.each(['calc', 'my calc', 'Calculator.add'])('accepts %s', (name) => {
        expect(folderNameProblem(name)).toBeUndefined();
    });

    it.each([
        ['', 'is empty'],
        ['..', 'is ".."'],
        ['a\\b', 'contains "\\\\"'],
        ['a:b', 'contains ":"'],
        ['calc.', 'ends with a space or a dot'],
        ['NUL', 'is a reserved name on Windows'],
        ['com1.txt', 'is a reserved name on Windows'],
    ])('refuses %j', (name, problem) => {
        expect(folderNameProblem(name)).toBe(problem);
    });
});

describe('newConfigurationName', () => {
    it('uses the workspace folder name, with a number when it is taken in any case', () => {
        expect(newConfigurationName('calc', [])).toBe('calc');
        expect(newConfigurationName('calc', ['Calc', 'calc-2'])).toBe('calc-3');
    });

    it('replaces characters a folder name cannot have', () => {
        expect(newConfigurationName('a:b?', [])).toBe('a-b-');
        expect(newConfigurationName('..', [])).toBe('recording');
    });
});

describe('addOrReplaceTarget', () => {
    const file: RecordingConfigurationFile = { configurations: [calc] };
    const subtract = { ...addTarget, signature: 'com.example.Calculator.subtract(int,int)' };
    const chosenCalc = { name: 'calc', language: 'java', isNew: false };

    function updatedFile(start: RecordingConfigurationFile, target = subtract) {
        const updated = addOrReplaceTarget(start, chosenCalc, target);
        if (!updated.ok) {
            throw new Error(updated.reason);
        }
        return updated.file;
    }

    it('adds a new target at the end of the configuration', () => {
        const updated = updatedFile(file);
        expect(updated.configurations[0].targets).toEqual([addTarget, subtract]);
        expect(updated.configurations[0].java).toEqual(calc.java);
        expect(file.configurations[0].targets).toEqual([addTarget]);
    });

    it('replaces the capture of a target with the same signature, in place', () => {
        const updated = updatedFile(updatedFile(file), { ...addTarget, capture: [] });
        expect(updated.configurations[0].targets.map((t) => [t.signature, t.capture])).toEqual([
            [addTarget.signature, []],
            [subtract.signature, addTarget.capture],
        ]);
    });

    it('adds a new configuration with the target', () => {
        const updated = addOrReplaceTarget(
            { configurations: [] },
            { ...chosenCalc, isNew: true },
            addTarget,
        );
        expect(updated).toEqual({
            ok: true,
            file: { configurations: [{ name: 'calc', language: 'java', targets: [addTarget] }] },
        });
    });

    it('refuses when the chosen configuration was renamed or given another language meanwhile', () => {
        const reason = 'the configuration "calc" for java is no longer in the file';
        expect(
            addOrReplaceTarget(
                { configurations: [{ ...calc, name: 'calc-main' }] },
                chosenCalc,
                addTarget,
            ),
        ).toEqual({ ok: false, reason });
        expect(
            addOrReplaceTarget(
                { configurations: [{ ...calc, language: 'csharp' }] },
                chosenCalc,
                addTarget,
            ),
        ).toEqual({ ok: false, reason });
    });

    it('refuses a new configuration whose name was taken meanwhile, in any case', () => {
        expect(
            addOrReplaceTarget(file, { name: 'Calc', language: 'java', isNew: true }, addTarget),
        ).toEqual({
            ok: false,
            reason: 'a configuration named "Calc" was added meanwhile',
        });
    });
});

describe('withConfiguration', () => {
    it('adds an empty configuration after the others when there is none with the name', () => {
        const file: RecordingConfigurationFile = {
            configurations: [{ ...calc, language: 'csharp' }],
        };
        expect(withConfiguration(file, 'app', 'java').configurations).toEqual([
            file.configurations[0],
            { name: 'app', language: 'java', targets: [] },
        ]);
    });

    it('returns the same file when the configuration is there', () => {
        const file: RecordingConfigurationFile = { configurations: [calc] };
        expect(withConfiguration(file, 'calc', 'java')).toBe(file);
    });
});

describe('reading and writing the file', () => {
    it('reads a missing file as one without configurations', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'recording-config-'));
        expect(await readRecordingConfigurationFile(join(dir, 'auto-debugger.json'))).toEqual({
            ok: true,
            file: { configurations: [] },
            exists: false,
        });
    });

    it('creates the .vscode folder and reads back what it wrote', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'recording-config-'));
        const path = join(dir, '.vscode', 'auto-debugger.json');
        await writeRecordingConfigurationFile(path, { configurations: [calc] });
        expect(await readRecordingConfigurationFile(path)).toEqual({
            ok: true,
            file: { configurations: [calc] },
            exists: true,
        });
        expect(await readFile(path, 'utf8')).toMatch(/^{\n {4}"configurations"/);
    });

    it('reports a file with invalid JSON instead of reading it as empty', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'recording-config-'));
        const path = join(dir, 'auto-debugger.json');
        await writeFile(path, '{ oops');
        expect((await readRecordingConfigurationFile(path)).ok).toBe(false);
    });
});
