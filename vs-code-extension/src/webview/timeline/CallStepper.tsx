import { useState } from 'preact/hooks';
import { formatCount } from '../../helpers';
import { parseCallIndex } from '../../model/callIndexInput';

interface CallStepperProps {
    selectedCallIndex: number;
    callCount: number;
    onSelectCall: (callIndex: number) => void;
    onStep: (delta: number) => void;
}

/**
 * Step Back / Step Forward buttons, the selected call, and a field to move to a call by its index.
 */
export function CallStepper({
    selectedCallIndex,
    callCount,
    onSelectCall,
    onStep,
}: CallStepperProps) {
    const [moveToText, setMoveToText] = useState('');
    const [moveToError, setMoveToError] = useState<string>();

    const moveToTypedCall = () => {
        const parsed = parseCallIndex(moveToText, callCount);
        if (parsed.ok) {
            setMoveToError(undefined);
            onSelectCall(parsed.callIndex);
        } else {
            setMoveToError(parsed.reason);
        }
    };

    return (
        <div class="stepper">
            <vscode-button
                secondary
                icon="arrow-up"
                disabled={selectedCallIndex === 0}
                onClick={() => onStep(-1)}
            >
                Step Back
            </vscode-button>
            <vscode-button
                secondary
                icon="arrow-down"
                disabled={selectedCallIndex >= callCount - 1}
                onClick={() => onStep(1)}
            >
                Step Forward
            </vscode-button>
            <span class="selected-call">Selected call {formatCount(selectedCallIndex)}</span>
            <vscode-textfield
                class="move-to-field"
                placeholder="Call index"
                aria-label="Call index to move to"
                value={moveToText}
                invalid={moveToError !== undefined}
                onInput={(e: Event) => {
                    setMoveToText((e.currentTarget as HTMLInputElement).value);
                    setMoveToError(undefined);
                }}
                onKeyDown={(e: KeyboardEvent) => {
                    if (e.key === 'Enter') {
                        moveToTypedCall();
                    }
                }}
            />
            <vscode-button secondary onClick={moveToTypedCall}>
                Move to Call
            </vscode-button>
            {moveToError && <span class="problem">{moveToError}</span>}
        </div>
    );
}
