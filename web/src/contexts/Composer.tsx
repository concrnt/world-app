import { Composer } from '../components/Composer'
import { MessageContainer } from '../components/message'
import { MessageSkeleton } from '../components/message/MessageSkeleton'
import { Suspense, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Message } from '@concrnt/worldlib'
import { AnimatePresence, motion } from 'motion/react'
import { Button, Divider, useTheme, useOverlayStack, useOverlayAnyOpen } from '@concrnt/ui'
import { CssVar } from '../types/Theme'
import { useIsMobile } from '../hooks/useIsMobile'
import { useKeyboard } from './Keyboard'
import { currentPostContext } from './PostContext'

export type ComposerMode = 'normal' | 'reply' | 'reroute'

interface ComposerContextState {
    open: (destinations: string[], mode?: ComposerMode, targetMessage?: Message<any>, profile?: string) => void
    close: () => void
}

interface Props {
    children: React.ReactNode
}

const ComposerContext = createContext<ComposerContextState>({
    open: () => {},
    close: () => {}
})

export const ComposerProvider = (props: Props) => {
    const isMobile = useIsMobile()

    const [showComposer, setShowComposer] = useState(false)
    const [destinations, setDestinations] = useState<string[]>([])
    // open()時の投稿先を覚えておき、Composerの「デフォルトに戻す」の復帰先にする
    const [defaultDestinations, setDefaultDestinations] = useState<string[]>([])
    const [mode, setMode] = useState<ComposerMode>('normal')
    const [targetMessage, setTargetMessage] = useState<Message<any> | undefined>(undefined)
    const [profile, setProfile] = useState<string | undefined>(undefined)

    const open = useCallback(
        (destinations: string[], mode?: ComposerMode, targetMessage?: Message<any>, profile?: string) => {
            setDestinations(destinations)
            setDefaultDestinations(destinations)
            setMode(mode ?? 'normal')
            setTargetMessage(targetMessage)
            setProfile(profile)
            setShowComposer(true)
        },
        []
    )

    const close = useCallback(() => {
        setShowComposer(false)
        setMode('normal')
        setTargetMessage(undefined)
    }, [])

    const anyOverlayOpen = useOverlayAnyOpen()
    useEffect(() => {
        if (showComposer || anyOverlayOpen) return
        const onKeyDown = (e: KeyboardEvent): void => {
            if (e.key !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return
            const target = e.target as HTMLElement
            if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return
            // autoFocusされる入力欄に「n」が入力されないようにする
            e.preventDefault()
            const postCtx = currentPostContext()
            open(postCtx.destinations, undefined, undefined, postCtx.profile)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [showComposer, anyOverlayOpen, open])

    const value = useMemo(
        () => ({
            open,
            close
        }),
        [open, close]
    )

    return (
        <ComposerContext.Provider value={value}>
            <div
                style={{
                    width: '100%',
                    height: '100%',
                    position: 'relative',
                    overflow: 'hidden'
                }}
            >
                {props.children}
                {showComposer && (
                    <div
                        style={{
                            width: '100%',
                            height: '100%',
                            position: 'absolute',
                            top: 0,
                            left: 0
                        }}
                    >
                        {isMobile ? (
                            <ComposerOverlayMobile
                                destinations={destinations}
                                setDestinations={setDestinations}
                                defaultDestinations={defaultDestinations}
                                mode={mode}
                                targetMessage={targetMessage}
                                initialProfile={profile}
                                onClosed={close}
                            />
                        ) : (
                            <ComposerOverlayDesktop
                                destinations={destinations}
                                setDestinations={setDestinations}
                                defaultDestinations={defaultDestinations}
                                mode={mode}
                                targetMessage={targetMessage}
                                initialProfile={profile}
                                onClosed={close}
                            />
                        )}
                    </div>
                )}
            </div>
        </ComposerContext.Provider>
    )
}

interface ComposerOverlayProps {
    destinations: string[]
    setDestinations: (destinations: string[]) => void
    defaultDestinations: string[]
    mode: ComposerMode
    targetMessage?: Message<any>
    initialProfile?: string
    onClosed: () => void
}

// モバイル用の全画面モーダルのchrome（背景・アニメーション・キャンセルボタン）を担当し、中身はComposerに任せる。
// ソフトキーボードに合わせて高さを追従させる。
// app版はdisableInputAccessoryViewでアクセサリービューが無いためキーボードとの隙間を式に足しているが、
// webはブラウザのアクセサリーバーが健在でそれ自体が隙間になるので足さない(意図的な差分)
const ComposerOverlayMobile = (props: ComposerOverlayProps) => {
    const { t } = useTranslation('', { keyPrefix: 'contexts.composer' })
    const [willClose, setWillClose] = useState(false)
    const theme = useTheme()
    const keyboard = useKeyboard()

    return (
        <AnimatePresence onExitComplete={props.onClosed}>
            {!willClose && (
                <motion.div
                    style={{
                        width: '100%',
                        height: '100%',
                        backgroundColor: CssVar.backdropBackground,
                        display: 'flex',
                        flexDirection: 'column',
                        paddingTop: 'env(safe-area-inset-top)'
                    }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.1 }}
                >
                    <div
                        style={{
                            height: `calc(100dvh - ${keyboard.height}px - env(safe-area-inset-top))`,
                            display: 'flex',
                            flexDirection: 'column',
                            maxHeight: '80vh',
                            transition: `height ${keyboard.duration || 0.1}s cubic-bezier(0.22, 1, 0.36, 1)`
                        }}
                    >
                        <div
                            style={{
                                backgroundColor: CssVar.contentBackground,
                                color: CssVar.contentText,
                                flex: 1,
                                display: 'flex',
                                flexDirection: 'column',
                                padding: CssVar.space(2),
                                gap: CssVar.space(2),
                                borderRadius: theme.variant === 'classic' ? undefined : CssVar.round(1),
                                margin:
                                    theme.variant === 'classic' ? undefined : `${CssVar.space(2)} ${CssVar.space(2)} 0`,
                                overflow: 'auto'
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center' }}>
                                <Button
                                    variant="text"
                                    onClick={() => setWillClose(true)}
                                    style={{
                                        fontSize: '0.9rem',
                                        padding: 0
                                    }}
                                >
                                    {t('cancel')}
                                </Button>
                            </div>

                            <Divider />

                            {props.targetMessage && (
                                <>
                                    <TargetPreview target={props.targetMessage} />
                                    <Divider />
                                </>
                            )}

                            <Composer
                                autoFocus
                                destinations={props.destinations}
                                setDestinations={props.setDestinations}
                                defaultDestinations={props.defaultDestinations}
                                mode={props.mode}
                                targetMessage={props.targetMessage}
                                initialProfile={props.initialProfile}
                                onPost={() => setWillClose(true)}
                            />
                        </div>
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}

// デスクトップ用のchrome。v1と同様の「上寄せ・幅700px・半透明バックドロップ」のシンプルなモーダル
const ComposerOverlayDesktop = (props: ComposerOverlayProps) => {
    const { t } = useTranslation('', { keyPrefix: 'contexts.composer' })
    const [willClose, setWillClose] = useState(false)
    const theme = useTheme()
    const stack = useOverlayStack()

    // Escで閉じる。ネイティブpopover(モードセレクタ等)や上に乗ったオーバーレイ(select/confirm)があればそちらを先に閉じる
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent): void => {
            if (e.key !== 'Escape' || e.defaultPrevented) return
            if (document.querySelector(':popover-open')) return
            if (stack.closeTop()) return
            setWillClose(true)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [stack])

    return (
        <AnimatePresence onExitComplete={props.onClosed}>
            {!willClose && (
                <motion.div
                    style={{
                        position: 'absolute',
                        inset: 0,
                        backgroundColor: 'rgba(0, 0, 0, 0.5)',
                        display: 'flex',
                        justifyContent: 'center',
                        alignItems: 'flex-start',
                        paddingTop: '10vh',
                        overflow: 'hidden'
                    }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    onClick={() => setWillClose(true)}
                >
                    <motion.div
                        style={{
                            width: 'min(700px, 90vw)',
                            maxHeight: '75vh',
                            backgroundColor: CssVar.contentBackground,
                            color: CssVar.contentText,
                            borderRadius: theme.variant === 'classic' ? undefined : CssVar.round(1),
                            padding: CssVar.space(2),
                            display: 'flex',
                            flexDirection: 'column',
                            gap: CssVar.space(2),
                            overflow: 'auto',
                            boxShadow: '0 8px 32px rgba(0, 0, 0, 0.35)'
                        }}
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.15 }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div style={{ display: 'flex', alignItems: 'center' }}>
                            <Button
                                variant="text"
                                onClick={() => setWillClose(true)}
                                style={{
                                    fontSize: '0.9rem',
                                    padding: 0
                                }}
                            >
                                {t('cancel')}
                            </Button>
                        </div>

                        <Divider />

                        {props.targetMessage && (
                            <>
                                <TargetPreview target={props.targetMessage} />
                                <Divider />
                            </>
                        )}

                        <Composer
                            autoFocus
                            autoGrow
                            destinations={props.destinations}
                            setDestinations={props.setDestinations}
                            defaultDestinations={props.defaultDestinations}
                            mode={props.mode}
                            targetMessage={props.targetMessage}
                            initialProfile={props.initialProfile}
                            onPost={() => setWillClose(true)}
                        />
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}

// リプライ/リルート先のプレビュー。タップで1行表示と全文表示を切り替える。
// 切り替え元のクロスフェードと高さの変形を同時に進める
const TargetPreview = (props: { target: Message<any> }) => {
    const [full, setFull] = useState(false)
    const [height, setHeight] = useState<number>()
    const content = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const el = content.current!
        const observer = new ResizeObserver(() => setHeight(el.offsetHeight))
        observer.observe(el)
        return () => observer.disconnect()
    }, [])

    return (
        <motion.div
            style={{ overflow: 'hidden', flexShrink: 0, cursor: 'pointer' }}
            initial={false}
            animate={{ height }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            onClick={() => setFull(!full)}
        >
            <div ref={content} style={{ position: 'relative' }}>
                <AnimatePresence mode="popLayout" initial={false}>
                    <motion.div
                        key={String(full)}
                        style={{ pointerEvents: 'none' }}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.15 }}
                    >
                        <Suspense fallback={<MessageSkeleton />}>
                            <MessageContainer
                                oneline={!full}
                                forceExpanded
                                disableFooterAndLink
                                uri={props.target.uri}
                                hint={props.target.hint}
                            />
                        </Suspense>
                    </motion.div>
                </AnimatePresence>
            </div>
        </motion.div>
    )
}

export const useComposer = () => {
    return useContext(ComposerContext)
}
