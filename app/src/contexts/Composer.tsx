import { Composer } from '../components/Composer'
import { MessageContainer } from '../components/message'
import { MessageSkeleton } from '../components/message/MessageSkeleton'
import { Suspense, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Message } from '@concrnt/worldlib'
import { AnimatePresence, motion } from 'motion/react'
import { Button, Divider, useTheme } from '@concrnt/ui'
import { CssVar } from '../types/Theme'
import { useKeyboard } from './Keyboard'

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
                <div
                    style={{
                        width: '100%',
                        height: '100%',
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        overflow: 'hidden'
                    }}
                >
                    {props.children}
                </div>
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
                        <ComposerOverlay
                            destinations={destinations}
                            setDestinations={setDestinations}
                            defaultDestinations={defaultDestinations}
                            mode={mode}
                            targetMessage={targetMessage}
                            initialProfile={profile}
                            onClosed={close}
                        />
                    </div>
                )}
            </div>
        </ComposerContext.Provider>
    )
}

// 全画面モーダルのchrome（背景・アニメーション・キャンセルボタン）を担当し、中身はComposerに任せる
const ComposerOverlay = (props: {
    destinations: string[]
    setDestinations: (destinations: string[]) => void
    defaultDestinations: string[]
    mode: ComposerMode
    targetMessage?: Message<any>
    initialProfile?: string
    onClosed: () => void
}) => {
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
                            // disableInputAccessoryViewによりアクセサリービューが無いため、キーボードとの隙間を自前で確保する
                            height: `calc(100dvh - ${keyboard.height}px - env(safe-area-inset-top) - ${
                                keyboard.visible ? CssVar.space(2) : '0px'
                            })`,
                            display: 'flex',
                            flexDirection: 'column',
                            maxHeight: '80vh',
                            // iOSキーボードは立ち上がりの速いスプリングで動くため、ease-outだと追従が遅れて見える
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
            style={{ overflow: 'hidden', flexShrink: 0 }}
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
