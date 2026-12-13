import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RecordingConfiguration } from '../src/model/recordingConfiguration';
import { buildRecordRequest, recordRunDirectory } from '../src/recording/recordRequest';
import { errorsOf, examplesDir, readJson } from './helpers/schemaValidation';

const dividerConfiguration: RecordingConfiguration = {
    name: 'divider',
    language: 'java',
    targets: [
        {
            signature: 'com.example.Divider.divide(int,int)',
            displayName: 'Divider.divide(int,int)',
            file: 'src/com/example/Divider.java',
            capture: ['arg:0', 'arg:1', 'field:calls'],
            captureNames: ['a', 'b', 'field calls'],
        },
    ],
    java: { source: 'src', classpath: [] },
    comment: 'kept in the file, not sent',
};

describe('buildRecordRequest', () => {
    it('sends the targets and the backend part, with the workspace folder as baseDir', () => {
        const request = buildRecordRequest(dividerConfiguration, '/home/user/divider');
        expect(request).toEqual(readJson(join(examplesDir, 'divider', 'request.json')));
        expect(errorsOf('request', request)).toBe('');
    });

    it('leaves out a displayName and a backend part the configuration lacks', () => {
        const request = buildRecordRequest(
            {
                name: 'calc',
                language: 'java',
                targets: [{ signature: 'Calc.add(int,int)', capture: [] }],
            },
            '/w',
        );
        expect(request.targets).toEqual([{ signature: 'Calc.add(int,int)', capture: [] }]);
        expect('java' in request).toBe(false);
        expect(errorsOf('request', request)).toBe('');
    });
});

describe('recordRunDirectory', () => {
    it('is the configuration name under the output root', () => {
        expect(recordRunDirectory('/runs', 'calc')).toBe(join('/runs', 'calc'));
    });
});
