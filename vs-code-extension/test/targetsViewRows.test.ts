import { describe, expect, it } from 'vitest';
import type { RecordingConfiguration, RecordingTarget } from '../src/model/recordingConfiguration';
import { captureDescription, targetsViewContent } from '../src/recording/targetsViewRows';

const addTarget: RecordingTarget = {
    signature: 'com.example.Calculator.add(int,int)',
    displayName: 'Calculator.add(int, int)',
    file: 'src/com/example/Calculator.java',
    capture: ['0:int', '1:int', 'int:total'],
    captureNames: ['a', 'b', 'field total'],
};

const calc: RecordingConfiguration = { name: 'calc', language: 'java', targets: [addTarget] };

describe('targetsViewContent', () => {
    it('makes a row per configuration with a row per target under it', () => {
        const content = targetsViewContent({
            ok: true,
            exists: true,
            file: { configurations: [calc, { name: 'empty', language: 'java', targets: [] }] },
        });
        expect(content.state).toBe('targets');
        expect(content.configurations.map((c) => [c.label, c.description])).toEqual([
            ['calc', 'java'],
            ['empty', 'java'],
        ]);
        const [row] = content.configurations[0].targets;
        expect([row.label, row.description, row.tooltip]).toEqual([
            'Calculator.add(int, int)',
            'a, b, field total',
            'com.example.Calculator.add(int,int)\nFile: src/com/example/Calculator.java\nCaptured: a, b, field total',
        ]);
        expect(row.configuration).toBe(calc);
    });

    it('labels a target without displayName with its signature', () => {
        const withoutDisplayName = { ...addTarget, displayName: undefined };
        const content = targetsViewContent({
            ok: true,
            exists: true,
            file: { configurations: [{ ...calc, targets: [withoutDisplayName] }] },
        });
        expect(content.configurations[0].targets[0].label).toBe(addTarget.signature);
    });

    it('shows no rows for a missing file or one without targets, so the welcome message shows', () => {
        expect(
            targetsViewContent({ ok: true, exists: false, file: { configurations: [] } }),
        ).toEqual({
            state: 'noTargets',
            configurations: [],
        });
        expect(
            targetsViewContent({
                ok: true,
                exists: true,
                file: { configurations: [{ ...calc, targets: [] }] },
            }).state,
        ).toBe('noTargets');
    });

    it('keeps why the file is invalid', () => {
        expect(targetsViewContent({ ok: false, reason: 'not valid JSON' })).toEqual({
            state: 'invalidFile',
            configurations: [],
            problem: 'not valid JSON',
        });
    });
});

describe('captureDescription', () => {
    it('counts the values when the names are missing or do not fit the capture', () => {
        expect(captureDescription({ ...addTarget, captureNames: undefined })).toBe('3 values');
        expect(captureDescription({ ...addTarget, captureNames: ['a'] })).toBe('3 values');
        expect(captureDescription({ ...addTarget, capture: ['0:int'], captureNames: [] })).toBe(
            '1 value',
        );
    });

    it('says when nothing is captured', () => {
        expect(captureDescription({ ...addTarget, capture: [], captureNames: [] })).toBe(
            'nothing captured',
        );
    });
});
