import { join } from 'node:path';
import type { RecordingConfiguration } from '../model/recordingConfiguration';
import { SUPPORTED_SCHEMA_VERSION } from '../runs/contractJsonChecks';

/** The file passed to `record --request`, defined by the contract's `request.schema.json`. */
export interface RecordRequest {
    schemaVersion: number;
    name: string;
    language: string;
    targets: { signature: string; displayName?: string; capture: string[] }[];
    baseDir: string;
    /** The backend part, under the key named like `language`, e.g. `java`. */
    [backendPart: string]: unknown;
}

/**
 * The request to record `configuration`. Relative paths in its backend part are resolved by the backend against
 * `baseDir`, the workspace folder. Keys only the extension reads, such as a target's `file`, are left out.
 */
export function buildRecordRequest(
    configuration: RecordingConfiguration,
    baseDir: string,
): RecordRequest {
    const { name, language } = configuration;
    const request: RecordRequest = {
        schemaVersion: SUPPORTED_SCHEMA_VERSION,
        name,
        language,
        targets: configuration.targets.map(({ signature, displayName, capture }) => ({
            signature,
            ...(displayName !== undefined && { displayName }),
            capture,
        })),
        baseDir,
    };
    if (configuration[language] !== undefined) {
        request[language] = configuration[language];
    }
    return request;
}

/** Each configuration records into its own run directory, which the next recording of it replaces. */
export function recordRunDirectory(outputRoot: string, configurationName: string): string {
    return join(outputRoot, configurationName);
}
