import { useState } from 'react'
import type { CSSProperties } from 'react'
import { IconButton } from './IconButton'
import styles from './RefreshButton.module.css'

interface Props {
    onRefresh: () => Promise<unknown>
    size?: number
    style?: CSSProperties
}

export const RefreshButton = ({ onRefresh, size = 16, style }: Props) => {
    const [state, setState] = useState<'idle' | 'refreshing' | 'done'>('idle')

    return (
        <IconButton
            onClick={async () => {
                if (state !== 'idle') return
                setState('refreshing')
                // 一瞬で終わっても回転が見えるよう、最低0.5秒は回す
                await Promise.all([onRefresh(), new Promise((resolve) => setTimeout(resolve, 500))])
                setState('done')
                setTimeout(() => setState('idle'), 2000)
            }}
            style={style}
        >
            <svg
                width={size}
                height={size}
                viewBox="0 0 24 24"
                fill="currentColor"
                style={{ animation: state === 'refreshing' ? `${styles.rotate} 1s linear infinite` : undefined }}
            >
                {state === 'done' ? (
                    <path d="M9 16.17L4.17 12l-1.4 1.4L9 19 21 7l-1.41-1.41z" />
                ) : (
                    <path d="M19 8l-4 4h3c0 3.31-2.69 6-6 6-1.01 0-1.97-.25-2.8-.7l-1.46 1.46C8.97 19.54 10.43 20 12 20c4.42 0 8-3.58 8-8h3l-4-4zM6 12c0-3.31 2.69-6 6-6 1.01 0 1.97.25 2.8.7l1.46-1.46C15.03 4.46 13.57 4 12 4c-4.42 0-8 3.58-8 8H1l4 4 4-4H6z" />
                )}
            </svg>
        </IconButton>
    )
}
