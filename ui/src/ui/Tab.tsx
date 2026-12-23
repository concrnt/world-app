import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import { motion } from 'motion/react'
import { CssVar } from '../types/Theme'
import { ButtonBase } from './ButtonBase'
import { useTabsID } from './Tabs'

interface Props {
    selected?: boolean
    children: ReactNode
    onClick?: (e: MouseEvent<HTMLButtonElement>) => void
    style?: CSSProperties
}

const indicatorInlineInset = `calc(${CssVar.space(1)} / 2)`
const indicatorHeight = '4px'

const tabPadding = '0.5rem'

export const Tab = (props: Props) => {
    const tabsID = useTabsID()
    return (
        <ButtonBase
            style={{
                flex: 1,
                width: '100%',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                fontSize: '0.9rem',
                fontWeight: 500,
                fontFamily: 'inherit',
                borderRadius: CssVar.round(1),
                padding: `${tabPadding} ${tabPadding} 0`,
                ...props.style
            }}
            onClick={props.onClick}
            pressedStyle={{
                backgroundColor: `rgb(from ${CssVar.backdropText} r g b / 0.08)`
            }}
        >
            <div
                style={{
                    position: 'relative',
                    display: 'inline-flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    alignSelf: 'stretch',
                    paddingInline: indicatorInlineInset,
                    paddingBottom: tabPadding
                }}
            >
                {props.children}
                {props.selected && (
                    <motion.div
                        layoutId={'tab-underline-' + tabsID}
                        style={{
                            position: 'absolute',
                            height: indicatorHeight,
                            backgroundColor: props.style?.color ?? CssVar.backdropText,
                            bottom: 0,
                            left: 0,
                            right: 0
                        }}
                        transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                    />
                )}
            </div>
        </ButtonBase>
    )
}
