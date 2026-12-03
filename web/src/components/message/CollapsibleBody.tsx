import type { CSSProperties, ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, CssVar } from '@concrnt/ui'

const clipHeight = 450
const gradationHeight = 80

interface Props {
    forceExpanded?: boolean
    children: ReactNode
}

export const CollapsibleBody = (props: Props) => {
    const [expanded, setExpanded] = useState(props.forceExpanded ?? false)
    const { t } = useTranslation('', { keyPrefix: 'components.collapsibleBody' })

    // 単体ページ(forceExpanded)は本文を 50dvh に収めて中をスクロールさせ、下の返信一覧に届くようにする
    const clip: CSSProperties = props.forceExpanded
        ? { maxHeight: '50dvh', overflowY: 'auto' }
        : expanded
          ? {}
          : { maxHeight: `${clipHeight}px`, overflow: 'hidden' }

    return (
        <div style={{ position: 'relative', ...clip }}>
            {props.children}
            <div
                style={{
                    display: expanded ? 'none' : 'flex',
                    position: 'absolute',
                    top: `${clipHeight - gradationHeight}px`,
                    left: 0,
                    width: '100%',
                    height: `${gradationHeight}px`,
                    background: `linear-gradient(transparent, ${CssVar.contentBackground})`,
                    alignItems: 'center',
                    justifyContent: 'center'
                }}
            >
                <Button
                    onClick={(e) => {
                        e.stopPropagation()
                        setExpanded(true)
                    }}
                >
                    {t('showMore')}
                </Button>
            </div>
        </div>
    )
}
