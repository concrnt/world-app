import { AnimatePresence, motion, useAnimationControls } from 'motion/react'
import type { ReactNode } from 'react'
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useImperativeHandle,
    useMemo,
    useRef,
    useState
} from 'react'
import { NavigationProvider } from '../contexts/Navigation'
import { useClient } from '../contexts/Client'
import { GuestNoticeView } from '../contexts/GuestNotice'
import { isSwipeCancelled, useSwipeGuard } from '@concrnt/ui'

import { MdArrowBack } from 'react-icons/md'

interface StackLayoutContextState {
    set: (child: ReactNode) => void
    // allowGuest: ゲストでも開ける画面(招待状)。それ以外はゲストには代わりに案内のビューを出す
    push: (child: ReactNode, opts?: { allowGuest?: boolean }) => void
    pop: () => boolean
    clear: () => boolean
}

const StackLayoutContext = createContext<StackLayoutContextState>({
    set: () => {},
    push: () => {},
    pop: () => false,
    clear: () => false
})

export type StackLayoutRef = StackLayoutContextState

interface Props {
    children: ReactNode
    ref?: React.Ref<StackLayoutRef>
}

export const StackLayout = (props: Props) => {
    const [stack, setStack] = useState<ReactNode[]>([])
    const { client } = useClient()

    const set = useCallback(
        (child: ReactNode) => {
            setStack([client.isGuest ? <GuestNoticeView /> : child])
        },
        [client.isGuest]
    )

    const push = useCallback(
        (child: ReactNode, opts?: { allowGuest?: boolean }) => {
            setStack((prev) => [...prev, client.isGuest && !opts?.allowGuest ? <GuestNoticeView /> : child])
        },
        [client.isGuest]
    )

    const pop = useCallback(() => {
        const hasPopped = stack.length > 0
        setStack((prev) => {
            const newStack = [...prev]
            void newStack.pop()
            return newStack
        })
        return hasPopped
    }, [stack.length])

    const clear = useCallback(() => {
        const hasCleared = stack.length > 0
        setStack([])
        return hasCleared
    }, [stack.length])

    useImperativeHandle(props.ref, () => ({
        push,
        pop,
        set,
        clear
    }))

    const value = useMemo(
        () => ({
            push,
            pop,
            set,
            clear
        }),
        [push, pop, set, clear]
    )

    return (
        <StackLayoutContext.Provider value={value}>
            <div
                data-test-id="stack-layout"
                style={{
                    width: '100%',
                    position: 'relative',
                    overflow: 'hidden',
                    display: 'flex',
                    flex: 1
                }}
            >
                {props.children}

                <NavigationProvider
                    backNode={
                        <div
                            style={{
                                width: '100%',
                                height: '100%',
                                display: 'flex',
                                justifyContent: 'center',
                                alignItems: 'center'
                            }}
                            onClick={() => {
                                pop()
                            }}
                        >
                            <MdArrowBack size={24} />
                        </div>
                    }
                >
                    <AnimatePresence>
                        {stack.map((child, index) => {
                            const isFrontmost = index === stack.length - 1
                            return (
                                <SwipableView key={index} enabled={isFrontmost} onPop={pop}>
                                    {child}
                                </SwipableView>
                            )
                        })}
                    </AnimatePresence>
                </NavigationProvider>
            </div>
        </StackLayoutContext.Provider>
    )
}

const SwipableView = ({ enabled, onPop, children }: { enabled: boolean; onPop: () => void; children: ReactNode }) => {
    const width = window.innerWidth

    const controls = useAnimationControls()

    const initialized = useRef(false)

    // directionLockでyにロックされた縦スクロールでもonDragEndは発火し、infoには
    // 生のジェスチャの速度が入るため、xロック時以外はpop判定しない。
    // 横スワイプ中にブラウザがタッチをスクロールとして奪う(pointercancel)のも防ぐ
    const swipe = useSwipeGuard(enabled)

    useEffect(() => {
        if (initialized.current) {
            controls.set({ x: 0 })
        } else {
            void controls.start({ x: 0, transition: { duration: 0.12 } })
            initialized.current = true
        }
    }, [controls])

    const popDistance = Math.max(80, width * 0.3) // 画面幅の30% or 80px
    const popVelocity = 50 // px/s 目安

    return (
        <motion.div
            ref={swipe.ref}
            style={{
                position: 'absolute',
                top: 0,
                width: '100%',
                height: '100%',
                touchAction: 'pan-y',
                display: 'flex',
                flexDirection: 'column',
                flex: 1
            }}
            initial={{ x: width || '100%' }}
            animate={controls}
            exit={{ x: width || '100%', transition: { duration: 0.12 } }}
            drag={enabled ? 'x' : false}
            dragDirectionLock
            dragElastic={0}
            dragMomentum={false}
            dragConstraints={enabled ? { left: 0, right: width } : undefined}
            onPointerDownCapture={(e) => {
                // テキスト選択中はスワイプバックを開始しない(選択ハンドル操作・拡張と競合するため)
                if (window.getSelection()?.toString()) e.stopPropagation()
            }}
            onDirectionLock={swipe.onDirectionLock}
            onDragEnd={(event, info) => {
                if (!enabled) return

                // ブラウザがタッチを奪った(指はまだ画面上)。残る/消えるの判定はせず元の位置へ戻す
                if (isSwipeCancelled(event)) {
                    void controls.start({ x: 0, transition: { duration: 0.12 } })
                    return
                }

                const shouldPop =
                    swipe.lockedDirection.current === 'x' &&
                    (info.offset.x > popDistance || info.velocity.x > popVelocity)

                if (shouldPop) {
                    onPop()
                } else {
                    void controls.start({ x: 0, transition: { duration: 0.12 } })
                }
            }}
        >
            {children}
        </motion.div>
    )
}

export const useStack = () => {
    return useContext(StackLayoutContext)
}
