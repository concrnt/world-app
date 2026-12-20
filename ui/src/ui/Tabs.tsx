import type { CSSProperties, ReactNode } from 'react'
import { CssVar } from '../types/Theme'
import { HorizontalLayout } from './HorizontalLayout'
import styles from './Tabs.module.css'

interface Props {
    children: ReactNode
    style?: CSSProperties
    variant?: 'classic' | 'world'
}

export const Tabs = (props: Props) => {
    return (
        <HorizontalLayout
            className={styles.tabs}
            style={{
                justifyContent: 'space-around',
                flexShrink: 0,
                borderBottom: `1px solid ${CssVar.divider}`,
                backgroundColor: (props.variant ?? 'world') === 'classic' ? CssVar.backdropBackground : 'transparent',
                ...props.style
            }}
        >
            {props.children}
        </HorizontalLayout>
    )
}
