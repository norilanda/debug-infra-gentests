import type { CapturableValue, TargetDescription } from '../model/targetDescription';

export interface CaptureChoice {
    captureKey: string;
    kind: CapturableValue['kind'];
    /** The name as in the source. */
    label: string;
    /** The short type, with `static` before a static field's, e.g. `static int`. */
    description: string;
    picked: boolean;
}

/**
 * One choice per capturable value of `target`, in its order. Ticked: the values in `storedCapture` when the target is
 * already in the configuration, otherwise the arguments only, since naive tests with instance fields often don't
 * compile.
 */
export function captureChoices(
    target: TargetDescription,
    storedCapture?: readonly string[],
): CaptureChoice[] {
    return target.capturable.map((value) => {
        const shortType = target.typeNames?.[value.type] ?? value.type;
        return {
            captureKey: value.captureKey,
            kind: value.kind,
            label: value.name,
            description: value.static ? `static ${shortType}` : shortType,
            picked: storedCapture
                ? storedCapture.includes(value.captureKey)
                : value.kind === 'argument',
        };
    });
}

/** The name the Targets view shows for each of `captureKeys`, in their order, e.g. `a`, `field total`. */
export function captureNamesOf(
    target: TargetDescription,
    captureKeys: readonly string[],
): string[] {
    return captureKeys.map((key) => {
        const value = target.capturable.find((v) => v.captureKey === key);
        if (!value) {
            return key;
        }
        if (value.kind === 'argument') {
            return value.name;
        }
        return value.static ? `static field ${value.name}` : `field ${value.name}`;
    });
}
