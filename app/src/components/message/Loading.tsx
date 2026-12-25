import { ConcrntLogo, CssVar } from '@concrnt/ui'
import type { ReactNode } from 'react'

export const Loading = (): ReactNode => {
    return (
        <div
            style={{
                display: 'flex',
                justifyContent: 'center',
                padding: '16px 0'
            }}
        >
            <ConcrntLogo
                spinning
                size="24px"
                upperColor={CssVar.contentTextDim}
                lowerColor={CssVar.contentTextDim}
                frameColor={CssVar.contentTextDim}
            />
        </div>
    )
}
