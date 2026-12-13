import { describe, expect, it } from 'vitest';
import type { RunSummary } from '../src/model/run';
import { recordingOutcome } from '../src/recording/recordingOutcome';

function writtenRun(status: RunSummary['status'], error?: string) {
    const run: RunSummary = {
        schemaVersion: 1,
        language: 'java',
        targets: [{ targetId: 0, signature: 'Calc.add(int,int)', captured: [] }],
        status,
        error,
        createdAt: '2026-12-13T10:00:00Z',
    };
    return { ok: true as const, run };
}

describe('recordingOutcome', () => {
    it('opens a run that finished', () => {
        expect(recordingOutcome(0, writtenRun('ok'), '')).toEqual({ kind: 'runWritten' });
    });

    it('opens a failed run and gives its error', () => {
        expect(recordingOutcome(1, writtenRun('failed', 'No calls were recorded'), '')).toEqual({
            kind: 'runWritten',
            failure: 'No calls were recorded',
        });
    });

    it('gives the exit code when run.json says ok but the backend failed', () => {
        expect(recordingOutcome(2, writtenRun('ok'), '')).toEqual({
            kind: 'runWritten',
            failure: 'the backend ended with exit code 2',
        });
    });

    it('gives the last line of stderr, after log lines and a stack trace, when the backend refused before writing run.json', () => {
        const stderr = [
            "20:58:44.877 [main] ERROR RecordCommand - The request can't be recorded",
            'java.lang.IllegalArgumentException: The request has 2 targets',
            '\tat Runner.main(Runner.java:37)',
            '  Error: The request has 2 targets; the Java backend records one.  ',
            '',
        ].join('\n');
        expect(recordingOutcome(1, undefined, stderr)).toEqual({
            kind: 'noRun',
            failure: 'Error: The request has 2 targets; the Java backend records one.',
        });
    });

    it('gives the exit code when the backend refused without a message', () => {
        expect(recordingOutcome(3, undefined, ' \n')).toEqual({
            kind: 'noRun',
            failure: 'the backend ended with exit code 3',
        });
    });

    it('fails when the backend ended well without writing run.json', () => {
        expect(recordingOutcome(0, undefined, '')).toEqual({
            kind: 'noRun',
            failure: 'the backend ended without writing run.json',
        });
    });

    it('gives the reason when the written run.json is unreadable', () => {
        const reason = 'run.json is missing the required key "status"';
        expect(recordingOutcome(0, { ok: false, reason }, '')).toEqual({
            kind: 'noRun',
            failure: reason,
        });
    });
});
