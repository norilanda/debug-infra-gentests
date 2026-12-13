import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { escapeRegExp } from '../helpers';
import type {
    RecordingConfiguration,
    RecordingConfigurationFile,
    RecordingTarget,
} from '../model/recordingConfiguration';
import { isNonEmptyString, isObject } from '../runs/contractJsonChecks';

const fileName = 'auto-debugger.json';

export type RecordingConfigurationFileLoad =
    { ok: true; file: RecordingConfigurationFile; exists: boolean } | { ok: false; reason: string };

/** Reads the file; a missing file reads as one without configurations. */
export async function readRecordingConfigurationFile(
    path: string,
): Promise<RecordingConfigurationFileLoad> {
    let text: string;
    try {
        text = await readFile(path, 'utf8');
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
            return { ok: true, file: { configurations: [] }, exists: false };
        }
        return { ok: false, reason: `Cannot read ${fileName}: ${(e as Error).message}` };
    }
    const parsed = parseAndValidateRecordingConfigurationFile(text);
    return parsed.ok ? { ...parsed, exists: true } : parsed;
}

export async function writeRecordingConfigurationFile(
    path: string,
    file: RecordingConfigurationFile,
): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(file, null, 4) + '\n', 'utf8');
}

export function parseAndValidateRecordingConfigurationFile(
    text: string,
): { ok: true; file: RecordingConfigurationFile } | { ok: false; reason: string } {
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch (e) {
        return { ok: false, reason: `${fileName} is not valid JSON: ${(e as Error).message}` };
    }
    if (!isObject(data)) {
        return { ok: false, reason: `${fileName} is not a JSON object` };
    }
    const configurations = data.configurations ?? [];
    if (!Array.isArray(configurations)) {
        return { ok: false, reason: `"configurations" in ${fileName} is not a list` };
    }

    const seenNames = new Set<string>();
    for (let i = 0; i < configurations.length; i++) {
        const problem = configurationProblem(configurations[i], seenNames);
        if (problem) {
            return { ok: false, reason: `Configuration ${i + 1} in ${fileName}: ${problem}` };
        }
    }
    return { ok: true, file: { ...data, configurations } as RecordingConfigurationFile };
}

/** `seenNames` collects the names in lower case, so a name used twice is found. */
function configurationProblem(value: unknown, seenNames: Set<string>): string | undefined {
    if (!isObject(value)) {
        return 'not a JSON object';
    }
    if (!isNonEmptyString(value.name)) {
        return '"name" is missing or empty';
    }
    const nameProblem = folderNameProblem(value.name);
    if (nameProblem) {
        return `the name "${value.name}" can't be used as a folder name for its runs: it ${nameProblem}`;
    }
    // Folder names ignore case on Windows and macOS, so `Calc` and `calc` would share a run folder
    const folderKey = value.name.toLowerCase();
    if (seenNames.has(folderKey)) {
        return `the name "${value.name}" is used by another configuration too (upper and lower case count as the same)`;
    }
    seenNames.add(folderKey);
    if (!isNonEmptyString(value.language)) {
        return `"language" of "${value.name}" is missing or empty`;
    }
    if (!Array.isArray(value.targets)) {
        return `"targets" of "${value.name}" is missing or not a list`;
    }
    const badTarget = value.targets.findIndex((target) => !isRecordingTarget(target));
    if (badTarget >= 0) {
        return `target ${badTarget + 1} of "${value.name}" needs a "signature" and a "capture" list of strings`;
    }
    const badCaptureNames = value.targets.findIndex(
        (target: Record<string, unknown>) =>
            target.captureNames !== undefined && !isListOfStrings(target.captureNames),
    );
    if (badCaptureNames >= 0) {
        return `"captureNames" of target ${badCaptureNames + 1} of "${value.name}" is not a list of strings`;
    }
    return undefined;
}

function isRecordingTarget(value: unknown): boolean {
    return (
        isObject(value) &&
        isNonEmptyString(value.signature) &&
        Array.isArray(value.capture) &&
        isListOfStrings(value.capture) &&
        (value.displayName === undefined || typeof value.displayName === 'string') &&
        (value.file === undefined || typeof value.file === 'string')
    );
}

function isListOfStrings(value: unknown): boolean {
    return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

// Windows rules too: run folders may be opened from Windows, e.g. through \\wsl.localhost
// eslint-disable-next-line no-control-regex -- control characters are among them
const charactersNotInFolderNames = /[<>:"/\\|?*\u0000-\u001f]/;
const reservedWindowsNames = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Why `name` can't be a folder name, completing "it …", e.g. `contains "/"`; `undefined` when it can. */
export function folderNameProblem(name: string): string | undefined {
    if (name.trim() === '') {
        return 'is empty';
    }
    if (name === '.' || name === '..') {
        return `is "${name}"`;
    }
    const badCharacter = charactersNotInFolderNames.exec(name)?.[0];
    if (badCharacter !== undefined) {
        return `contains ${JSON.stringify(badCharacter)}`;
    }
    if (/[ .]$/.test(name)) {
        return 'ends with a space or a dot';
    }
    if (reservedWindowsNames.test(name)) {
        return 'is a reserved name on Windows';
    }
    return undefined;
}

/**
 * A name for a new configuration, from the workspace folder's name with characters a folder can't have replaced, and
 * a number added if another configuration has it, e.g. `calc-2`.
 */
export function newConfigurationName(
    workspaceFolderName: string,
    takenNames: readonly string[],
): string {
    let base = workspaceFolderName
        .replace(new RegExp(charactersNotInFolderNames.source, 'g'), '-')
        .replace(/[ .]+$/, '');
    if (folderNameProblem(base) !== undefined) {
        base = 'recording';
    }
    const takenFolderKeys = new Set(takenNames.map((taken) => taken.toLowerCase()));
    let name = base;
    for (let n = 2; takenFolderKeys.has(name.toLowerCase()); n++) {
        name = `${base}-${n}`;
    }
    return name;
}

/**
 * Why `name` can't name a new configuration, as a sentence for the name's input box; `undefined` when it can. Checked
 * like the names in the file: usable as a folder name, and not taken, upper and lower case counting as the same.
 */
export function newConfigurationNameProblem(
    name: string,
    takenNames: readonly string[],
): string | undefined {
    const nameProblem = folderNameProblem(name);
    if (nameProblem) {
        return `The name names the folder of its runs, so it can't be used: it ${nameProblem}.`;
    }
    const folderKey = name.toLowerCase();
    const taken = takenNames.find((takenName) => takenName.toLowerCase() === folderKey);
    if (taken !== undefined) {
        return `The configuration "${taken}" has this name already (upper and lower case count as the same).`;
    }
    return undefined;
}

/**
 * The configurations of `language` whose backend part (e.g. `java`) a new configuration can copy: the first of each
 * different backend part, so configurations that share their options are offered once.
 */
export function backendPartSources(
    configurations: readonly RecordingConfiguration[],
    language: string,
): RecordingConfiguration[] {
    const seenBackendParts = new Set<string>();
    return configurations.filter((configuration) => {
        if (configuration.language !== language || configuration[language] === undefined) {
            return false;
        }
        const backendPartText = JSON.stringify(configuration[language]);
        if (seenBackendParts.has(backendPartText)) {
            return false;
        }
        seenBackendParts.add(backendPartText);
        return true;
    });
}

/** The configuration a target goes into, as the user chose it: one in the file, or a new one. */
export interface ChosenConfiguration {
    name: string;
    language: string;
    isNew: boolean;
    /**
     * The backend part the configuration gets if it has none: copied from another configuration, or proposed by the
     * backend. A configuration that has one keeps it and gets only the keys it lacks, e.g. a `jar` built since.
     */
    backendPart?: unknown;
}

/**
 * `file` with `target` in the chosen configuration: it replaces a target with the same `signature` in place, or is
 * added at the end; a new configuration is added. `file` itself isn't changed. `reason` completes "…, because …" when
 * the file no longer fits the choice, e.g. the configuration was renamed since it was chosen.
 */
export function addOrReplaceTarget(
    file: RecordingConfigurationFile,
    chosen: ChosenConfiguration,
    target: RecordingTarget,
): { ok: true; file: RecordingConfigurationFile } | { ok: false; reason: string } {
    const chosenFolderKey = chosen.name.toLowerCase();
    if (chosen.isNew) {
        if (file.configurations.some((c) => c.name.toLowerCase() === chosenFolderKey)) {
            return {
                ok: false,
                reason: `a configuration named "${chosen.name}" was added meanwhile`,
            };
        }
        const added: RecordingConfiguration = {
            name: chosen.name,
            language: chosen.language,
            targets: [target],
        };
        if (chosen.backendPart !== undefined) {
            added[chosen.language] = chosen.backendPart;
        }
        return { ok: true, file: { ...file, configurations: [...file.configurations, added] } };
    }

    const existing = file.configurations.find((c) => c.name === chosen.name);
    if (existing?.language !== chosen.language) {
        return {
            ok: false,
            reason: `the configuration "${chosen.name}" for ${chosen.language} is no longer in the file`,
        };
    }
    const sameSignature = existing.targets.findIndex((t) => t.signature === target.signature);
    // Keys of the stored target that the extension doesn't write are kept
    const targets =
        sameSignature >= 0
            ? existing.targets.map((t, i) => (i === sameSignature ? { ...t, ...target } : t))
            : [...existing.targets, target];
    const backendPart = withMissingKeys(existing[chosen.language], chosen.backendPart);
    const updated: RecordingConfiguration =
        backendPart !== undefined
            ? { ...existing, targets, [chosen.language]: backendPart }
            : { ...existing, targets };
    return {
        ok: true,
        file: {
            ...file,
            configurations: file.configurations.map((c) => (c === existing ? updated : c)),
        },
    };
}

/** `stored` with the keys of `proposed` it lacks; `proposed` when nothing is stored; `stored` unchanged otherwise. */
function withMissingKeys(stored: unknown, proposed: unknown): unknown {
    if (stored === undefined) {
        return proposed;
    }
    if (!isObject(stored) || !isObject(proposed)) {
        return stored;
    }
    const missing = Object.entries(proposed).filter(([key]) => !(key in stored));
    return { ...stored, ...Object.fromEntries(missing) };
}

/**
 * `file` with an empty configuration `name` added, with `backendPart` if given, unless one with that name is there;
 * `file` itself isn't changed.
 */
export function withConfiguration(
    file: RecordingConfigurationFile,
    name: string,
    language: string,
    backendPart?: unknown,
): RecordingConfigurationFile {
    if (file.configurations.some((c) => c.name === name)) {
        return file;
    }
    const added: RecordingConfiguration = { name, language, targets: [] };
    if (backendPart !== undefined) {
        added[language] = backendPart;
    }
    return { ...file, configurations: [...file.configurations, added] };
}

/**
 * `file` without the target `signature` of the configuration `configurationName`; the configuration stays, even when
 * empty, since it holds the backend's options. `file` itself isn't changed. `undefined` when the target isn't there.
 */
export function removeTarget(
    file: RecordingConfigurationFile,
    configurationName: string,
    signature: string,
): RecordingConfigurationFile | undefined {
    const configuration = file.configurations.find((c) => c.name === configurationName);
    if (!findTarget(configuration, signature)) {
        return undefined;
    }
    return {
        ...file,
        configurations: file.configurations.map((c) =>
            c === configuration
                ? { ...c, targets: c.targets.filter((t) => t.signature !== signature) }
                : c,
        ),
    };
}

/**
 * Where the configuration `name` is in the file's text: the offset of its `"name"` key, so the editor can show it.
 * `undefined` when it isn't found.
 */
export function configurationNameOffset(text: string, name: string): number | undefined {
    return new RegExp(`"name"\\s*:\\s*${escapeRegExp(JSON.stringify(name))}`).exec(text)?.index;
}

export function findTarget(
    configuration: RecordingConfiguration | undefined,
    signature: string,
): RecordingTarget | undefined {
    return configuration?.targets.find((t) => t.signature === signature);
}
