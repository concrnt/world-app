import type { ReactNode } from 'react'

interface Props {
    onClick?: () => void
    detail?: boolean
    left: ReactNode
    headerLeft: ReactNode
    headerRight?: ReactNode
    children?: ReactNode
}

export const MessageLayout = (props: Props) => {
    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'row',
                gap: '12px',
                overflow: 'hidden',
                userSelect: props.detail ? 'text' : undefined,
                WebkitUserSelect: props.detail ? 'text' : undefined
            }}
            onClick={(e) => {
                e.stopPropagation()
                if (!props.detail) props.onClick?.()
            }}
        >
            <div style={{ flexShrink: 0, marginTop: '4px' }}>{props.left}</div>
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    flex: 1,
                    overflow: 'hidden'
                }}
            >
                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px'
                    }}
                >
                    {props.headerLeft}
                    {props.headerRight}
                </div>
                {props.children}
            </div>
        </div>
    )
}
