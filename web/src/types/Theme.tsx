export interface Theme {
    content: {
        text: string
        link: string
        background: string
    }
    ui: {
        text: string
        background: string
        error?: string
        info?: string
        success?: string
        warning?: string
    }
    backdrop: {
        text: string
        background: string
    }
    divider: string
    variant: 'classic' | 'world'
    meta?: any
    space: string
    round: string
}

export const CssVar = {
    contentText: 'var(--content-text)',
    contentTextDim: 'var(--content-text-dim)',
    contentLink: 'var(--content-link)',
    contentBackground: 'var(--content-background)',
    uiText: 'var(--ui-text)',
    uiBackground: 'var(--ui-background)',
    uiError: 'var(--ui-error)',
    uiInfo: 'var(--ui-info)',
    uiSuccess: 'var(--ui-success)',
    uiWarning: 'var(--ui-warning)',
    backdropText: 'var(--backdrop-text)',
    backdropBackground: 'var(--backdrop-background)',
    divider: 'var(--divider)',
    space: (mul: number) => `calc(var(--space) * ${mul})`,
    round: (mul: number) => `calc(var(--round) * ${mul})`
}
