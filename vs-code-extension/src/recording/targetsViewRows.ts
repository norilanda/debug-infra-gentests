/** What the Targets view shows for `.vscode/auto-debugger.json`, without VS Code types, so it can be unit-tested. */

import type { RecordingConfiguration, RecordingTarget } from '../model/recordingConfiguration';
import type { RecordingConfigurationFileLoad } from './recordingConfigurationFile';

export interface ConfigurationRow {
    kind: 'configuration';
    configuration: RecordingConfiguration;
    label: string;
    description: string;
    targets: TargetRow[];
}

export interface TargetRow {
    kind: 'target';
    configuration: RecordingConfiguration;
    target: RecordingTarget;
    label: string;
    description: string;
    tooltip: string;
}

export type TargetsViewRow = ConfigurationRow | TargetRow;

/** Picks the view's welcome message; `targets` shows the rows. */
export type TargetsViewState = 'noFolder' | 'noTargets' | 'invalidFile' | 'targets';

export interface TargetsViewContent {
    state: TargetsViewState;
    configurations: ConfigurationRow[];
    /** Why the file can't be used, for `invalidFile`. */
    problem?: string;
}

/** The rows for the file; none when no configuration has a target, so the view shows how to add one. */
export function targetsViewContent(load: RecordingConfigurationFileLoad): TargetsViewContent {
    if (!load.ok) {
        return { state: 'invalidFile', configurations: [], problem: load.reason };
    }
    const configurations = load.file.configurations;
    if (configurations.every((c) => c.targets.length === 0)) {
        return { state: 'noTargets', configurations: [] };
    }
    return { state: 'targets', configurations: configurations.map(configurationRow) };
}

function configurationRow(configuration: RecordingConfiguration): ConfigurationRow {
    return {
        kind: 'configuration',
        configuration,
        label: configuration.name,
        description: configuration.language,
        targets: configuration.targets.map((target) => targetRow(configuration, target)),
    };
}

function targetRow(configuration: RecordingConfiguration, target: RecordingTarget): TargetRow {
    const description = captureDescription(target);
    const tooltipLines = [target.signature];
    if (target.file) {
        tooltipLines.push(`File: ${target.file}`);
    }
    tooltipLines.push(`Captured: ${description}`);
    return {
        kind: 'target',
        configuration,
        target,
        label: target.displayName ?? target.signature,
        description,
        tooltip: tooltipLines.join('\n'),
    };
}

/**
 * The captured values, e.g. `a, b, field total`. A target written by hand may lack `captureNames` or have names that
 * don't fit `capture`; it gets a count, since a `captureKey` isn't meant to be shown.
 */
export function captureDescription(target: RecordingTarget): string {
    const count = target.capture.length;
    if (count === 0) {
        return 'nothing captured';
    }
    if (target.captureNames?.length === count) {
        return target.captureNames.join(', ');
    }
    return count === 1 ? '1 value' : `${count} values`;
}
