import { createContext, useContext, useId } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { CssVar } from '../types/Theme'
import { HorizontalLayout } from './HorizontalLayout'
import styles from './Tabs.module.css'

interface Props {
    children: ReactNode
    style?: CSSProperties
    variant?: 'classic' | 'world'
}

const TabsIDContext = createContext('')

export const useTabsID = () => useContext(TabsIDContext)

export const Tabs = (props: Props) => {
    const id = useId()
    return (
        <TabsIDContext.Provider value={id}>
            <HorizontalLayout
                className={styles.tabs}
                style={{
                    justifyContent: 'space-around',
                    flexShrink: 0,
                    borderBottom: `1px solid ${CssVar.divider}`,
                    backgroundColor:
                        (props.variant ?? 'world') === 'classic' ? CssVar.backdropBackground : 'transparent',
                    ...props.style
                }}
            >
                {props.children}
            </HorizontalLayout>
        </TabsIDContext.Provider>
    )
}
