import { displayType, type RunSummary } from './run';
import type { RecordedCall } from './trace';
import type { CallOutcomeKind, ThrownException } from './tracePanelMessages';

export function callOutcomeKind(call: RecordedCall): CallOutcomeKind {
    if (call.outcome) {
        return call.outcome.kind;
    }

    return call.exit === null ? 'didNotFinish' : 'notRecorded';
}

export function thrownException(call: RecordedCall, run: RunSummary): ThrownException | undefined {
    if (call.outcome?.kind !== 'threw') {
        return undefined;
    }
    const { exception, message } = call.outcome;
    const thrown: ThrownException = { type: exception, shownType: displayType(run, exception) };
    if (message) {
        thrown.message = message;
    }
    return thrown;
}
