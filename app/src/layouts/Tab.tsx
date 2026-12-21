import type { CSSProperties, ReactNode } from 'react'
import { useEffect, useId, useState } from 'react'
import { Tabs, Tab } from '@concrnt/ui'
import { ActivityProvider } from '../contexts/Activity'

interface Tab {
    body: ReactNode
    tab: ReactNode
}

interface Props {
    selectedTab: string
    setSelectedTab: (tab: string) => void
    tabs: Record<string, Tab>
    tabStyle?: CSSProperties
    style?: CSSProperties
    placement?: 'upper' | 'lower'
}

export const TabLayout = (props: Props) => {
    const tabId = useId()

    // 起動時は選択中のタブだけ中身をマウントし、残りは少し遅らせて温める。
    // 非表示タブ(Explorer/Contacts等)はActivity hidden中でもrender-phaseのフェッチを発行し、
    // ホームの先頭取得と同一オリジンの接続を取り合うため。ActivityProvider自体は全タブ分マウントしたまま
    // (Notificationsはバッジ消去にuseActivity()を使う)。requestIdleCallbackは起動直後でも
    // すぐ発火してしまうので固定の猶予にする
    const [mountedTabs, setMountedTabs] = useState<Set<string>>(() => new Set([props.selectedTab]))
    useEffect(() => {
        // oxlint-disable-next-line react/set-state-in-effect -- 一度表示したタブをマウントしたまま保つための蓄積で、selectedTab からは導出できない
        setMountedTabs((prev) => {
            if (prev.has(props.selectedTab)) return prev
            return new Set([...prev, props.selectedTab])
        })
    }, [props.selectedTab])
    useEffect(() => {
        const timer = setTimeout(() => setMountedTabs(new Set(Object.keys(props.tabs))), 2000)
        return () => clearTimeout(timer)
        // oxlint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    return (
        <div
            data-testid="tab-layout"
            style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden'
            }}
        >
            {props.placement === 'upper' && (
                <>
                    <Tabs style={props.style}>
                        {Object.entries(props.tabs).map(([key, tab]) => (
                            <Tab
                                key={key}
                                groupId={tabId}
                                onClick={() => props.setSelectedTab(key)}
                                selected={key === props.selectedTab}
                                style={props.tabStyle}
                            >
                                {tab.tab}
                            </Tab>
                        ))}
                    </Tabs>
                </>
            )}

            {/* 全タブの本体を同じグリッドセルに重ねる。縦に並べると、タブ切替のコミット中に新旧両方が表示される一瞬があり、
                隠される側が下へ押し出された位置を motion(layoutId) が記録して、次に開いたとき選択インジケーターがそこから飛んでくる */}
            <div
                style={{
                    flex: 1,
                    minHeight: 0,
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr)',
                    gridTemplateRows: 'minmax(0, 1fr)'
                }}
            >
                {Object.entries(props.tabs).map(([key, tab]) => (
                    <ActivityProvider mode={key === props.selectedTab ? 'visible' : 'hidden'} key={key}>
                        <div style={{ gridArea: '1 / 1', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                            {mountedTabs.has(key) ? tab.body : null}
                        </div>
                    </ActivityProvider>
                ))}
            </div>

            {props.placement !== 'upper' && (
                <>
                    <Tabs style={props.style}>
                        {Object.entries(props.tabs).map(([key, tab]) => (
                            <Tab
                                style={props.tabStyle}
                                key={key}
                                onClick={() => props.setSelectedTab(key)}
                                selected={key === props.selectedTab}
                            >
                                {tab.tab}
                            </Tab>
                        ))}
                    </Tabs>
                </>
            )}
        </div>
    )
}
