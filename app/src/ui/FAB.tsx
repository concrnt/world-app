import type { CSSProperties, ReactNode, PointerEvent } from 'react'
import { useRef, useState } from 'react'
import { useOverlay } from '../contexts/Overlay'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { CssVar } from '../types/Theme'

// ボタンの中心から見た方向の角度(左=0°, 真上=90°)。各項目はこの角度の±22.5°を受け持つ
const menuAngles = { left: 0, upLeft: 45, up: 90 }
type MenuDirection = keyof typeof menuAngles

interface MenuItem {
    icon: ReactNode
    onSelect: () => void
}

interface Props {
    onClick?: () => void
    // ボタンからドラッグして指を放すと発動するショートカット
    menu?: Partial<Record<MenuDirection, MenuItem>>
    children: ReactNode
    style?: CSSProperties
}

const menuRadius = 96
const menuItemSize = 48

export const FAB = (props: Props) => {
    const overlay = useOverlay()

    const [pressed, setPressed] = useState(false)
    // 指がボタンの外に出るか長押ししてから、放すまでの間だけ値を持つ。x, yはボタンの中心
    const [menu, setMenu] = useState<{ x: number; y: number; active: MenuDirection | null } | null>(null)
    // マウスではドラッグして放してもclickが発火する(pointer captureでdown/upの対象が同じボタンになるため)
    const dragged = useRef(false)
    const longPressTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

    const handlePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        dragged.current = false
        setPressed(true)
        if (!props.menu) return
        const rect = e.currentTarget.getBoundingClientRect()
        longPressTimer.current = setTimeout(() => {
            setMenu((prev) => prev ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, active: null })
        }, 500)
    }

    const handlePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
        if (!props.menu || !pressed) return
        const rect = e.currentTarget.getBoundingClientRect()
        const x = rect.left + rect.width / 2
        const y = rect.top + rect.height / 2
        const dx = x - e.clientX
        const dy = y - e.clientY
        const outside = Math.hypot(dx, dy) > rect.width / 2
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI
        let active: MenuDirection | null = null
        if (outside) {
            for (const direction of ['left', 'upLeft', 'up'] as const) {
                if (props.menu[direction] && Math.abs(angle - menuAngles[direction]) <= 22.5) active = direction
            }
        }
        setMenu((prev) => {
            if (prev ? prev.active === active : !outside) return prev
            return { x, y, active }
        })
    }

    const handlePointerUp = () => {
        clearTimeout(longPressTimer.current)
        setPressed(false)
        if (!menu) return
        dragged.current = true
        setMenu(null)
        if (menu.active) props.menu?.[menu.active]?.onSelect()
    }

    const reset = () => {
        clearTimeout(longPressTimer.current)
        setPressed(false)
        setMenu(null)
    }

    if (!overlay.slot) return null

    return createPortal(
        <>
            <AnimatePresence>
                {menu &&
                    (['left', 'upLeft', 'up'] as const).map((direction) => {
                        const item = props.menu?.[direction]
                        if (!item) return null
                        const rad = (menuAngles[direction] * Math.PI) / 180
                        return (
                            <motion.div
                                key={direction}
                                style={{
                                    backgroundColor: CssVar.uiBackground,
                                    color: CssVar.uiText,
                                    borderRadius: '50%',
                                    boxShadow: '0 4px 8px rgba(0, 0, 0, 0.2)',
                                    width: menuItemSize,
                                    height: menuItemSize,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    position: 'fixed',
                                    left: menu.x - menuItemSize / 2,
                                    top: menu.y - menuItemSize / 2,
                                    pointerEvents: 'none'
                                }}
                                initial={{ x: 0, y: 0, scale: 0 }}
                                animate={{
                                    x: -Math.cos(rad) * menuRadius,
                                    y: -Math.sin(rad) * menuRadius,
                                    scale: menu.active === direction ? 1.3 : 1,
                                    transition: { type: 'spring', stiffness: 400, damping: 25 }
                                }}
                                exit={{ x: 0, y: 0, scale: 0, transition: { type: 'tween', duration: 0.15 } }}
                            >
                                {item.icon}
                            </motion.div>
                        )
                    })}
            </AnimatePresence>
            <motion.button
                onClick={() => {
                    if (!dragged.current) props.onClick?.()
                }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={reset}
                onBlur={reset}
                style={{
                    backgroundColor: CssVar.uiBackground,
                    border: 'none',
                    color: CssVar.uiText,
                    padding: '15px',
                    borderRadius: '50%',
                    boxShadow: '0 4px 8px rgba(0, 0, 0, 0.2)',
                    width: '60px',
                    height: '60px',
                    fontSize: '24px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    position: 'fixed',
                    bottom: `calc(4rem + env(safe-area-inset-bottom))`,
                    right: '1rem',
                    // ドラッグをブラウザのスクロールに奪われない(pointercancelにならない)ようにする
                    ...(props.menu && { touchAction: 'none' }),
                    ...(pressed && { filter: 'brightness(0.9)' }),
                    ...props.style
                }}
                initial={{ scale: 0 }}
                animate={{ scale: 1, transition: { type: 'spring', stiffness: 260, damping: 20 } }}
                exit={{ scale: 0, transition: { type: 'tween', duration: 0.2 } }}
            >
                {props.children}
            </motion.button>
        </>,
        overlay.slot
    )
}
