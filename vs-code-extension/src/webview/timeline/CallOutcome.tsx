import type { CallOutcomeKind, ThrownException } from '../../model/tracePanelMessages';

interface CallOutcomeProps {
    outcome: CallOutcomeKind;
    exception?: ThrownException;
}

/** The original outcome of a call: an icon (none when outcomes weren't recorded) and a label. */
export function CallOutcome({ outcome, exception }: CallOutcomeProps) {
    const { icon, label } = outcomeLooks[outcome];
    const withMessage = (type: string) =>
        exception?.message ? `${type}: ${exception.message}` : type;
    const text = exception ? withMessage(exception.shownType) : label;
    const tooltip = exception ? `${label} ${withMessage(exception.type)}` : label;
    return (
        <span class={`outcome outcome-${outcome}`} title={tooltip}>
            {icon ? <vscode-icon name={icon} /> : <span class="no-icon" />}
            <span>{text}</span>
        </span>
    );
}

/** The codicon name (none: no icon) and the label of each outcome. The icon colors are in trace.css. */
const outcomeLooks: Record<CallOutcomeKind, { icon?: string; label: string }> = {
    returned: { icon: 'pass', label: 'Returned' },
    threw: { icon: 'error', label: 'Threw' },
    didNotFinish: { icon: 'circle-slash', label: 'Did not finish' },
    notRecorded: { label: 'Not recorded' },
};
