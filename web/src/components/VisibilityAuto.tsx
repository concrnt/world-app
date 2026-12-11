import type { CSSProperties, ReactNode } from 'react'
import { createContext, useContext, useEffect, useRef, useState } from 'react'

type Listener = (visible: boolean) => void

const VisibilityContext = createContext<Set<Listener> | undefined>(undefined)

interface Props {
    style?: CSSProperties
    children: ReactNode
}

// content-visibility: auto の div。スキップ中(画面外)の内容は描画されず innerText なども読めないので、
// 表示/スキップの切り替わりを useVisibilityChange で配下に伝える
export const VisibilityAuto = (props: Props) => {
    const ref = useRef<HTMLDivElement>(null)
    const [listeners] = useState(() => new Set<Listener>())

    useEffect(() => {
        const el = ref.current
        if (!el) return
        const onChange = (e: Event) => {
            const visible = !(e as ContentVisibilityAutoStateChangeEvent).skipped
            listeners.forEach((listener) => listener(visible))
        }
        el.addEventListener('contentvisibilityautostatechange', onChange)
        return () => {
            el.removeEventListener('contentvisibilityautostatechange', onChange)
        }
    }, [listeners])

    return (
        <div ref={ref} style={{ contentVisibility: 'auto', ...props.style }}>
            <VisibilityContext.Provider value={listeners}>{props.children}</VisibilityContext.Provider>
        </div>
    )
}

// 包んでいる VisibilityAuto が表示された(true)/スキップされた(false)ときに呼ばれる。VisibilityAuto の外では呼ばれない
export const useVisibilityChange = (onChange: Listener): void => {
    const listeners = useContext(VisibilityContext)

    useEffect(() => {
        if (!listeners) return
        listeners.add(onChange)
        return () => {
            listeners.delete(onChange)
        }
    }, [listeners, onChange])
}
