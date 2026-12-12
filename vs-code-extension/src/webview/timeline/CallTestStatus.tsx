import type { CallTest, CallTestState } from '../../model/tracePanelMessages';

export const NO_TEST_TOOLTIP = 'No test was generated for this call';

/** The state of the test that repeats a call, as an icon and a label, or the "No test" marker when no test does. */
export function CallTestStatus({ test }: { test: CallTest | undefined }) {
    if (!test) {
        return (
            <span class="test-status test-none" title={NO_TEST_TOOLTIP}>
                <span class="no-icon" />
                <span>No test</span>
            </span>
        );
    }
    const { icon, label } = testStateLooks[test.state];
    const tooltip = [`${test.name}: ${label}`, test.message].filter(Boolean).join('\n');
    return (
        <span class={`test-status test-${test.state}`} title={tooltip}>
            <vscode-icon name={icon} spin={test.state === 'running'} />
            <span>{label}</span>
        </span>
    );
}

/** The codicon name and the label of each test state. The icon colors are in trace.css. */
const testStateLooks: Record<CallTestState, { icon: string; label: string }> = {
    passed: { icon: 'pass', label: 'Passed' },
    failed: { icon: 'error', label: 'Failed' },
    errored: { icon: 'warning', label: 'Could not run' },
    skipped: { icon: 'debug-step-over', label: 'Skipped' },
    notRun: { icon: 'circle-outline', label: 'Not run' },
    running: { icon: 'loading', label: 'Running' },
};
