import { Children, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

interface Props {
    children: ReactNode
    gap?: string
    // 収まらなかった子の数(全部収まれば 0)を受け取り、行の末尾に置く要素を返す
    more: (hidden: number) => ReactNode
}

// 子を 1 行に並べ、収まらない子を隠してその数を more に渡す。
// 幅が変わったら数え直せるよう、隠した子も外さずに並べたままにする
export const OverflowRow = (props: Props) => {
    const ref = useRef<HTMLDivElement>(null)
    const [hidden, setHidden] = useState(0)
    const count = Children.count(props.children)
    useLayoutEffect(() => {
        const el = ref.current
        if (!el) return
        const measure = () => {
            const right = el.getBoundingClientRect().right
            setHidden(Array.from(el.children).filter((c) => c.getBoundingClientRect().right > right + 0.5).length)
        }
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(el)
        return () => observer.disconnect()
    }, [count])

    const more = props.more(hidden)
    return (
        <div style={{ display: 'flex', alignItems: 'center', gap: props.gap }}>
            <div ref={ref} style={{ display: 'flex', gap: props.gap, minWidth: 0, overflow: 'hidden' }}>
                {Children.map(props.children, (child, i) => (
                    <div
                        style={{
                            display: 'flex',
                            flexShrink: 0,
                            maxWidth: '100%',
                            visibility: i >= count - hidden ? 'hidden' : undefined
                        }}
                    >
                        {child}
                    </div>
                ))}
            </div>
            {more && <div style={{ flexShrink: 0 }}>{more}</div>}
        </div>
    )
}
