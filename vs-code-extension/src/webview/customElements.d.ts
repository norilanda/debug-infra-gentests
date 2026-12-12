declare module 'preact' {
    namespace JSX {
        interface IntrinsicElements {
            'vscode-badge': JSX.HTMLAttributes<HTMLElement> & {
                variant?: 'default' | 'counter' | 'activity-bar-counter' | 'tab-header-counter';
            };
            'vscode-button': JSX.HTMLAttributes<HTMLElement> & {
                secondary?: boolean;
                disabled?: boolean;
                /** Codicon name of the icon before the text. */
                icon?: string;
                /** Codicon name of the icon after the text. */
                iconAfter?: string;
            };
            'vscode-icon': JSX.HTMLAttributes<HTMLElement> & {
                /** Codicon name, e.g. `pass`. */
                name: string;
                spin?: boolean;
                /** Makes the icon a button. */
                actionIcon?: boolean;
                /** What the button does, for screen readers. */
                label?: string;
            };
            'vscode-progress-ring': JSX.HTMLAttributes<HTMLElement>;
            'vscode-textfield': JSX.HTMLAttributes<HTMLElement> & {
                value?: string;
                placeholder?: string;
                invalid?: boolean;
            };
        }
    }
}

export {};
