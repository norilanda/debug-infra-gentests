import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RecordingConfigurationFile } from '../src/model/recordingConfiguration';
import {
    addOrReplaceTarget,
    backendPartSources,
    configurationNameOffset,
    folderNameProblem,
    newConfigurationName,
    newConfigurationNameProblem,
    parseAndValidateRecordingConfigurationFile,
    readRecordingConfigurationFile,
    removeTarget,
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
        [
            { ...calc, targets: [{ ...addTarget, captureNames: 'a, b' }] },
            '"captureNames" of target 1 of "calc" is not a list of strings',
        ],
    ])('names what is wrong with a configuration', (configuration, problem) => {
        expect(reason({ configurations: [configuration] })).toBe(
            `Configuration 1 in auto-debugger.json: ${problem}`,
        );
    });
});

describe('folderNameProblem', () => {
    // Only the whole name, or the name before a dot, is reserved on Windows
    it.each(['calc', 'my calc', 'Calculator.add', 'console', 'com0', 'nul-file', 'my.nul'])(
        'accepts %s',
        (name) => {
            expect(folderNameProblem(name)).toBeUndefined();
        },
    );

    it.each([
        ['', 'is empty'],
        ['   ', 'is empty'],
        ['..', 'is ".."'],
        ['a\\b', 'contains "\\\\"'],
        ['a:b', 'contains ":"'],
        ['a<b>', 'contains "<"'],
        ['say "hi"', 'contains "\\""'],
        ['a|b', 'contains "|"'],
        ['a?', 'contains "?"'],
        ['a*', 'contains "*"'],
        ['tab\there', 'contains "\\t"'],
        ['bell\u0007', 'contains "\\u0007"'],
        ['calc.', 'ends with a space or a dot'],
        ['calc ', 'ends with a space or a dot'],
        ['NUL', 'is a reserved name on Windows'],
        ['con', 'is a reserved name on Windows'],
        ['lpt9', 'is a reserved name on Windows'],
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
        expect(newConfigurationName('tab\there', [])).toBe('tab-here');
        expect(newConfigurationName('..', [])).toBe('recording');
    });

    it('drops spaces and dots at the end, which Windows folder names cannot have', () => {
        expect(newConfigurationName('calc. .', [])).toBe('calc');
    });
});

describe('newConfigurationNameProblem', () => {
    it('accepts a free name that can be a folder name', () => {
        expect(newConfigurationNameProblem('calc-2', ['calc'])).toBeUndefined();
    });

    it('refuses a name that is taken, whatever its case', () => {
        expect(newConfigurationNameProblem('CALC', ['calc'])).toBe(
            'The configuration "calc" has this name already (upper and lower case count as the same).',
        );
    });

    it("refuses a name that can't be a folder name", () => {
        expect(newConfigurationNameProblem('a/b', [])).toBe(
            'The name names the folder of its runs, so it can\'t be used: it contains "/".',
        );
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

    it('adds a new configuration with the backend part it copied', () => {
        const updated = addOrReplaceTarget(
            { configurations: [calc] },
            { name: 'calc-2', language: 'java', isNew: true, backendPart: calc.java },
            addTarget,
        );
        expect(updated.ok && updated.file.configurations[1]).toEqual({
            name: 'calc-2',
            language: 'java',
            targets: [addTarget],
            java: calc.java,
        });
    });

    it('gives an existing configuration the proposed backend part, or the keys its part lacks', () => {
        const proposed = { source: 'app/src', jar: 'app.jar' };
        const bare = { name: 'bare', language: 'java', targets: [] };
        const unbuilt = { name: 'unbuilt', language: 'java', targets: [], java: { source: 'src' } };
        const updated = addOrReplaceTarget(
            { configurations: [bare, calc] },
            { name: 'bare', language: 'java', isNew: false, backendPart: proposed },
            addTarget,
        );
        const completed = addOrReplaceTarget(
            { configurations: [unbuilt] },
            { name: 'unbuilt', language: 'java', isNew: false, backendPart: proposed },
            addTarget,
        );
        const kept = addOrReplaceTarget(
            { configurations: [calc] },
            { ...chosenCalc, backendPart: proposed },
            addTarget,
        );
        expect(updated.ok && updated.file.configurations[0]).toEqual({
            ...bare,
            targets: [addTarget],
            java: proposed,
        });
        expect(completed.ok && completed.file.configurations[0].java).toEqual({
            source: 'src',
            jar: 'app.jar',
        });
        expect(kept.ok && kept.file.configurations[0].java).toEqual(calc.java);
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

describe('removeTarget', () => {
    const subtract = { ...addTarget, signature: 'com.example.Calculator.subtract(int,int)' };
    const file: RecordingConfigurationFile = {
        configurations: [{ ...calc, targets: [addTarget, subtract] }],
    };

    it('removes the target and keeps the configuration with its backend part, even when empty', () => {
        const once = removeTarget(file, 'calc', addTarget.signature);
        expect(once?.configurations).toEqual([{ ...calc, targets: [subtract] }]);
        expect(removeTarget(once!, 'calc', subtract.signature)?.configurations).toEqual([
            { ...calc, targets: [] },
        ]);
        expect(file.configurations[0].targets).toHaveLength(2);
    });

    it('returns undefined when the configuration or the target is not there', () => {
        expect(removeTarget(file, 'other', addTarget.signature)).toBeUndefined();
        expect(
            removeTarget(file, 'calc', 'com.example.Calculator.divide(int,int)'),
        ).toBeUndefined();
    });
});

describe('configurationNameOffset', () => {
    it('finds the "name" key of the configuration, not a name that only starts the same', () => {
        const text = JSON.stringify(
            { configurations: [{ ...calc, name: 'calc-2' }, calc] },
            null,
            4,
        );
        expect(text.slice(configurationNameOffset(text, 'calc'))).toMatch(/^"name": "calc",/);
    });

    it('treats characters of the name literally', () => {
        const text = '{ "configurations": [{ "name": "a+b (1) $^[x]" }] }';
        expect(configurationNameOffset(text, 'a+b (1) $^[x]')).toBe(text.indexOf('"name"'));
        expect(configurationNameOffset(text, 'a.b')).toBeUndefined();
    });

    it('finds a name written with JSON escapes or other spacing, as a hand-edited file may have', () => {
        const escaped = JSON.stringify({ configurations: [{ name: 'say "hi" \\ there' }] });
        expect(configurationNameOffset(escaped, 'say "hi" \\ there')).toBe(
            escaped.indexOf('"name"'),
        );
        const spaced = '{ "configurations": [{ "name"  :\n  "calc" }] }';
        expect(configurationNameOffset(spaced, 'calc')).toBe(spaced.indexOf('"name"'));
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

    it('adds the backend part it is given', () => {
        const file: RecordingConfigurationFile = { configurations: [calc] };
        expect(withConfiguration(file, 'app', 'java', calc.java).configurations[1]).toEqual({
            name: 'app',
            language: 'java',
            targets: [],
            java: calc.java,
        });
    });
});

describe('backendPartSources', () => {
    it('offers each different backend part of the language once, skipping configurations without one', () => {
        const sameOptions = { ...calc, name: 'calc-copy' };
        const otherOptions = { ...calc, name: 'shop', java: { jar: 'shop.jar', source: 'src' } };
        const noOptions = { name: 'bare', language: 'java', targets: [] };
        const otherLanguage = { ...calc, name: 'cs', language: 'csharp', csharp: { project: 'a' } };
        expect(
            backendPartSources([calc, sameOptions, noOptions, otherOptions, otherLanguage], 'java'),
        ).toEqual([calc, otherOptions]);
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
