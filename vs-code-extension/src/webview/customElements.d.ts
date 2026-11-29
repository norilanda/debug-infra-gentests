declare module 'preact' {
    namespace JSX {
        interface IntrinsicElements {
            'vscode-badge': JSX.HTMLAttributes<HTMLElement> & {
                variant?: 'default' | 'counter' | 'activity-bar-counter' | 'tab-header-counter';
            };
            'vscode-progress-ring': JSX.HTMLAttributes<HTMLElement>;
        }
    }
}

export {};
