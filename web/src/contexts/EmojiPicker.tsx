import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Fuzzysort from 'fuzzysort'
import { motion } from 'motion/react'
import { CssVar } from '../types/Theme'
import { usePersistent } from '../hooks/usePersistent'
import { MdAccessTime, MdCached, MdSearch, MdClose } from 'react-icons/md'
import { useNavigate } from 'react-router-dom'
import { Button, CCImage, HorizontalLayout, IconButton, Popover, OverlaySurface } from '@concrnt/ui'
import { useClient } from './Client'
import { EMOJI_PACKAGE_SCHEMA, ensureEmojiPackageList } from '../utils/emojiPackages'
import type { List, ListEntry } from '@concrnt/worldlib'
import { useKeyboard } from './Keyboard'
import { useMediaProxy } from './MediaProxy'
import { useIsMobile } from '../hooks/useIsMobile'
import styles from './EmojiPicker.module.css'
import { VisibilityAuto } from '../components/VisibilityAuto'

// ---- Types ----

export interface Emoji {
    shortcode: string
    imageURL: string
    keywords?: string
}

export interface RawEmojiPackage {
    name: string
    iconURL: string
    description?: string
    credits?: string
    emojis: Emoji[]
}

export interface EmojiPackage extends RawEmojiPackage {
    packageURL: string
    fetchedAt: Date
}

// ---- Constants ----

// デスクトップの中央ダイアログ(380px)は8列、モバイルのボトムシートはapp版と同じ10列
const COLS_DESKTOP = 8
const COLS_MOBILE = 10

// ほぼ正方形はそのまま1マス。横長は縦横比を四捨五入した列数を取る。
const columnSpan = (ratio: number | undefined, cols: number): number => {
    if (ratio === undefined || !Number.isFinite(ratio) || ratio < 1.35) return 1
    return Math.min(cols, Math.max(2, Math.round(ratio)))
}

// 横長だけを保存する: 正方形は測り直しても並びが変わらないので、保存しなくても表示は動かない
const emojiAspectCache = new Map<string, number>(
    Object.entries(JSON.parse(localStorage.getItem('emojiPicker:aspect') ?? '{}'))
)

const packEmojiRows = (emojis: Emoji[], cols: number): { emoji: Emoji; span: number }[][] => {
    const pending = emojis.map((emoji) => ({
        emoji,
        span: columnSpan(emojiAspectCache.get(emoji.imageURL), cols)
    }))
    const rows: { emoji: Emoji; span: number }[][] = []
    while (pending.length > 0) {
        const row: { emoji: Emoji; span: number }[] = []
        let used = 0
        let index = 0
        while (index < pending.length && used < cols) {
            const cell = pending[index]
            if (used + cell.span <= cols) {
                row.push(cell)
                used += cell.span
                pending.splice(index, 1)
            } else {
                index += 1
            }
        }
        if (row.length === 0) {
            const cell = pending.shift()
            if (!cell) break
            cell.span = Math.min(cell.span, cols)
            row.push(cell)
        }
        rows.push(row)
    }
    return rows
}

// ---- Context ----

export interface EmojiPickerState {
    // anchor: 開いたボタン側が useAnchor() で宣言したアンカー名(デスクトップでボタンの右下に出す。省略時は画面中央)
    open: (onSelected: (emoji: Emoji) => void, anchor?: string) => void
    close: () => void
    search: (input: string, limit?: number) => Emoji[]
    packages: EmojiPackage[]
    packageURLs: string[]
    packageEntries: ListEntry[]
    // URLから絵文字パックを取得(localStorageキャッシュ付き)。投稿中の<emojipack>カード描画にも使う
    loadEmojiPackage: (url: string, noCache?: boolean) => Promise<EmojiPackage | null>
    addEmojiPackage: (url: string) => Promise<void>
    removeEmojiPackage: (key: string) => Promise<void>
    updateEmojiPackage: (url: string) => Promise<void>
}

// EmojiPickerProviderの外(guest/welcome)でも落ちずに参照できるよう、contextそのものも公開する
// (useEmojiPickerはプロバイダ外でthrowする)
export const EmojiPickerContext = createContext<EmojiPickerState | undefined>(undefined)

interface Props {
    children: React.ReactNode
}

export const EmojiPickerProvider = (props: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'contexts.emojiPicker' })
    const { client } = useClient()
    const onSelectedRef = useRef<((emoji: Emoji) => void) | null>(null)
    const [isOpen, setIsOpen] = useState(false)

    const keyboard = useKeyboard()
    const { getImageURL } = useMediaProxy()
    const [aspectTick, setAspectTick] = useState(0)
    const isMobile = useIsMobile()
    const navigate = useNavigate()

    const [frequentEmojis, setFrequentEmojis] = usePersistent<Emoji[]>('emojiPicker:frequent', [])
    const [query, setQuery] = useState('')
    const [activeTab, setActiveTab] = useState(0)
    // モバイルのみ: 検索欄フォーカス中(=キーボード表示中)は横一列ストリップ表示に切り替える
    const [searchBoxFocused, setSearchBoxFocused] = useState(false)
    const [sheetExpanded, setSheetExpanded] = useState(false)
    const [sheetDragHeight, setSheetDragHeight] = useState<number | null>(null)
    const sheetRef = useRef<HTMLDivElement>(null)
    const sheetDrag = useRef<{
        pointerId: number
        startY: number
        startHeight: number
        minHeight: number
        maxHeight: number
        height: number
    } | null>(null)
    const searchDragPending = useRef<{ pointerId: number; startY: number } | null>(null)
    // デスクトップのみ: 矢印キーとホバーで動く選択位置(rows を平らにした並びの index)
    const [selected, setSelected] = useState(0)
    // デスクトップのみ: 開いたボタンのアンカー名(nullなら画面中央にフォールバック)
    const [anchorName, setAnchorName] = useState<string | null>(null)

    const [emojiPackageList, setEmojiPackageList] = useState<List | null>(null)
    const [emojiPackageURLs, setEmojiPackageURLs] = useState<string[]>([])
    const [packageEntries, setPackageEntries] = useState<ListEntry[]>([])
    const [emojiPackages, setEmojiPackages] = useState<EmojiPackage[]>([])
    const allEmojis = useMemo(() => emojiPackages.flatMap((pkg) => pkg.emojis), [emojiPackages])

    const gridRef = useRef<HTMLDivElement>(null)
    const searchInputRef = useRef<HTMLInputElement>(null)

    const reloadEmojiPackageURLs = useCallback(async () => {
        const list = emojiPackageList ?? (await ensureEmojiPackageList(client))
        const entries = await list.entries.value()
        const urls = entries.map((e) => e.value?.href).filter((h): h is string => typeof h === 'string' && !!h)

        setEmojiPackageList(list)
        setPackageEntries(entries)
        setEmojiPackageURLs(Array.from(new Set(urls)))
    }, [client, emojiPackageList])

    useEffect(() => {
        let unmounted = false

        ensureEmojiPackageList(client)
            .then(async (list) => {
                const entries = await list.entries.value()
                const urls = entries.map((e) => e.value?.href).filter((h): h is string => typeof h === 'string' && !!h)

                if (unmounted) return
                setEmojiPackageList(list)
                setPackageEntries(entries)
                setEmojiPackageURLs(Array.from(new Set(urls)))
            })
            .catch((e) => {
                console.error('Failed to load emoji package list:', e)
            })

        return () => {
            unmounted = true
        }
    }, [client])

    const loadEmojiPackage = useCallback(async (url: string, noCache = false): Promise<EmojiPackage | null> => {
        const cacheKey = `emojiPackage:${url}`

        if (!noCache) {
            const cache = localStorage.getItem(cacheKey)
            if (cache) {
                try {
                    return JSON.parse(cache)
                } catch {
                    localStorage.removeItem(cacheKey)
                }
            }
        }

        try {
            const res = await fetch(url, {
                cache: noCache ? 'no-cache' : 'default',
                signal: AbortSignal.timeout(5000)
            })
            const raw: RawEmojiPackage = await res.json()
            const pkg: EmojiPackage = {
                ...raw,
                packageURL: url,
                fetchedAt: new Date()
            }
            localStorage.setItem(cacheKey, JSON.stringify(pkg))
            return pkg
        } catch (e) {
            console.error('Failed to fetch emoji package:', url, e)
            return null
        }
    }, [])

    useEffect(() => {
        let unmounted = false

        void Promise.all(emojiPackageURLs.map((url) => loadEmojiPackage(url))).then((packages) => {
            if (unmounted) return
            setEmojiPackages(packages.filter((pkg): pkg is EmojiPackage => pkg !== null))
        })

        return () => {
            unmounted = true
        }
    }, [emojiPackageURLs, loadEmojiPackage])

    // ---- Search ----

    const search = useCallback(
        (input: string, limit: number = 10): Emoji[] => {
            // threshold は既定(0.5)にしない: 長い shortcode の末尾への部分一致が落ちる
            const results = Fuzzysort.go(input, allEmojis, {
                keys: ['shortcode', 'keywords'],
                threshold: 0,
                limit: 0
            }).map((result) => result.obj)
            return results
                .filter((emoji, index) => results.findIndex((e) => e.imageURL === emoji.imageURL) === index)
                .slice(0, limit)
        },
        [allEmojis]
    )

    const searchResults = useMemo(() => {
        if (query.length > 0) {
            return search(query, 64)
        }
        return []
    }, [query, search])

    // ---- Actions ----

    const open = useCallback(
        (onSelected: (emoji: Emoji) => void, anchor?: string) => {
            onSelectedRef.current = onSelected
            setActiveTab(frequentEmojis.length > 0 ? 0 : 1)
            setQuery('')
            setSheetExpanded(false)
            setSheetDragHeight(null)
            setAnchorName(anchor ?? null)
            setIsOpen(true)
            // モバイルでは検索欄を自動フォーカスしない。キーボードはユーザーのタップで出す
            if (!isMobile) {
                setTimeout(() => searchInputRef.current?.focus(), 100)
            }
        },
        [frequentEmojis.length, isMobile]
    )

    const close = useCallback(() => {
        setIsOpen(false)
        setQuery('')
        setSearchBoxFocused(false)
        setSheetExpanded(false)
        setSheetDragHeight(null)
        onSelectedRef.current = null
    }, [])

    const addEmojiPackage = useCallback(
        async (url: string) => {
            const normalized = url.trim()
            if (!normalized || emojiPackageURLs.includes(normalized)) return

            const list = emojiPackageList ?? (await ensureEmojiPackageList(client))
            await list.addItem(client, normalized, EMOJI_PACKAGE_SCHEMA)
            await reloadEmojiPackageURLs()
        },
        [client, emojiPackageList, emojiPackageURLs, reloadEmojiPackageURLs]
    )

    const removeEmojiPackage = useCallback(
        async (key: string) => {
            const list = emojiPackageList ?? (await ensureEmojiPackageList(client))
            await client.api.delete(key)
            await list.items.refresh()
            list.entries.reload()
            await reloadEmojiPackageURLs()
        },
        [client, emojiPackageList, reloadEmojiPackageURLs]
    )

    const updateEmojiPackage = useCallback(
        async (url: string) => {
            localStorage.removeItem(`emojiPackage:${url}`)
            const pkg = await loadEmojiPackage(url, true)

            setEmojiPackages((prev) => {
                const rest = prev.filter((item) => item.packageURL !== url)
                return pkg
                    ? [...rest, pkg].sort(
                          (a, b) => emojiPackageURLs.indexOf(a.packageURL) - emojiPackageURLs.indexOf(b.packageURL)
                      )
                    : rest
            })
        },
        [emojiPackageURLs, loadEmojiPackage]
    )

    const selectEmoji = useCallback(
        (emoji: Emoji) => {
            const updated = frequentEmojis.filter((e) => e.shortcode !== emoji.shortcode)
            updated.unshift(emoji)
            setFrequentEmojis(updated.slice(0, 60))

            onSelectedRef.current?.(emoji)
        },
        [frequentEmojis, setFrequentEmojis]
    )

    // ---- Display data ----

    const effectiveActiveTab = useMemo(() => {
        if (activeTab > emojiPackages.length) {
            return emojiPackages.length > 0 ? 1 : 0
        }
        return activeTab
    }, [activeTab, emojiPackages.length])

    const title = useMemo(() => {
        if (query.length > 0) return t('searchResults')
        if (effectiveActiveTab === 0) return t('frequentlyUsed')
        return emojiPackages[effectiveActiveTab - 1]?.name ?? ''
    }, [query, effectiveActiveTab, emojiPackages, t])

    const displayEmojis = useMemo(() => {
        if (query.length > 0) return searchResults
        if (effectiveActiveTab === 0) return frequentEmojis
        return emojiPackages[effectiveActiveTab - 1]?.emojis ?? []
    }, [query, searchResults, effectiveActiveTab, frequentEmojis, emojiPackages])

    const cols = isMobile ? COLS_MOBILE : COLS_DESKTOP

    useEffect(() => {
        const unseen = new Set<string>()
        for (const emoji of displayEmojis) {
            if (!emojiAspectCache.has(emoji.imageURL)) unseen.add(emoji.imageURL)
        }
        if (unseen.size === 0) return

        let cancelled = false
        let started = false
        let left = unseen.size
        let changed = false
        const flush = () => {
            if (!started || left > 0 || !changed || cancelled) return
            localStorage.setItem(
                'emojiPicker:aspect',
                JSON.stringify(
                    Object.fromEntries([...emojiAspectCache].filter(([, ratio]) => columnSpan(ratio, cols) > 1))
                )
            )
            setAspectTick((n) => n + 1)
        }
        for (const url of unseen) {
            const img = new Image()
            const finish = () => {
                if (!cancelled && img.naturalWidth > 0 && img.naturalHeight > 0) {
                    const ratio = img.naturalWidth / img.naturalHeight
                    emojiAspectCache.set(url, ratio)
                    if (columnSpan(ratio, cols) > 1) changed = true
                } else if (!cancelled) {
                    emojiAspectCache.set(url, 1)
                }
                left -= 1
                flush()
            }
            img.onload = finish
            img.onerror = finish
            img.src = getImageURL(url, { maxHeight: 128 })
        }
        started = true
        flush()
        return () => {
            cancelled = true
        }
    }, [displayEmojis, getImageURL, cols])

    const rows = useMemo(() => {
        let index = 0
        return packEmojiRows(displayEmojis, cols).map((row) => row.map((cell) => ({ ...cell, index: index++ })))
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- aspectTick は縦横比の計測結果が増えたときに行を組み直すためのトリガー
    }, [displayEmojis, cols, aspectTick])
    const selectedEmoji = rows.flat()[selected]?.emoji

    // ---- Context value ----

    const value = useMemo(
        () => ({
            open,
            close,
            search,
            packages: emojiPackages,
            packageURLs: emojiPackageURLs,
            packageEntries,
            loadEmojiPackage,
            addEmojiPackage,
            removeEmojiPackage,
            updateEmojiPackage
        }),
        [
            open,
            close,
            search,
            emojiPackages,
            emojiPackageURLs,
            packageEntries,
            loadEmojiPackage,
            addEmojiPackage,
            removeEmojiPackage,
            updateEmojiPackage
        ]
    )

    const readSafeTop = (): number => {
        const probe = document.createElement('div')
        probe.style.paddingTop = 'env(safe-area-inset-top)'
        document.body.appendChild(probe)
        const top = parseFloat(getComputedStyle(probe).paddingTop) || 0
        probe.remove()
        return top
    }

    const onHandlePointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
        if (event.button !== 0) return
        const sheet = sheetRef.current
        if (!sheet) return
        const startHeight = sheet.getBoundingClientRect().height
        const maxHeight = window.innerHeight - readSafeTop() - 56
        event.currentTarget.setPointerCapture(event.pointerId)
        sheetDrag.current = {
            pointerId: event.pointerId,
            startY: event.clientY,
            startHeight,
            minHeight: 0,
            maxHeight,
            height: startHeight
        }
        setSheetDragHeight(startHeight)
    }

    const onHandlePointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
        const drag = sheetDrag.current
        if (!drag || drag.pointerId !== event.pointerId) return
        const next = Math.min(drag.maxHeight, Math.max(0, drag.startHeight + (drag.startY - event.clientY)))
        drag.height = next
        setSheetDragHeight(next)
    }

    const onHandlePointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
        const drag = sheetDrag.current
        if (!drag || drag.pointerId !== event.pointerId) return
        sheetDrag.current = null
        const half = window.innerHeight * 0.5
        if (drag.height < half - 80) {
            setIsOpen(false)
            setQuery('')
            setSearchBoxFocused(false)
            setSheetExpanded(false)
            onSelectedRef.current = null
            return
        }
        setSheetExpanded(drag.height > (half + drag.maxHeight) / 2)
        setSheetDragHeight(null)
    }

    const onSearchPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
        if (event.button !== 0) return
        searchDragPending.current = { pointerId: event.pointerId, startY: event.clientY }
    }

    const onSearchPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
        const pending = searchDragPending.current
        if (pending && pending.pointerId === event.pointerId && !sheetDrag.current) {
            if (Math.abs(event.clientY - pending.startY) < 8) return
            searchDragPending.current = null
            const sheet = sheetRef.current
            if (!sheet) return
            const startHeight = sheet.getBoundingClientRect().height
            const maxHeight = window.innerHeight - readSafeTop() - 56
            event.currentTarget.setPointerCapture(event.pointerId)
            sheetDrag.current = {
                pointerId: event.pointerId,
                startY: event.clientY,
                startHeight,
                minHeight: 0,
                maxHeight,
                height: startHeight
            }
            setSheetDragHeight(startHeight)
            return
        }
        onHandlePointerMove(event)
    }

    const expandSheetForSearch = (): void => {
        setSheetDragHeight(null)
        setSheetExpanded(true)
        // キーボード表示に伴うページのスクロールずれを補正
        setTimeout(() => {
            window.scrollTo(0, 0)
        }, 100)
    }

    const onSearchPointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
        const wasTap = searchDragPending.current?.pointerId === event.pointerId && !sheetDrag.current
        searchDragPending.current = null
        onHandlePointerUp(event)
        // タップ中に広げると、指の下へ絵文字が動いて離した瞬間に選択される
        if (wasTap && document.activeElement === searchInputRef.current) expandSheetForSearch()
    }

    const dismissKeyboard = (event: { target: EventTarget | null }): void => {
        const input = searchInputRef.current
        if (!input || document.activeElement !== input) return
        const box = input.parentElement
        if (box && event.target instanceof Node && box.contains(event.target)) return
        input.blur()
    }

    const sheetHeight =
        sheetDragHeight !== null
            ? `${sheetDragHeight}px`
            : sheetExpanded
              ? 'calc(100vh - env(safe-area-inset-top) - 56px)'
              : '50vh'

    return (
        <EmojiPickerContext.Provider value={value}>
            {props.children}

            <OverlaySurface open={isOpen && isMobile} onClose={close}>
                <>
                    {/* Backdrop */}
                    <motion.div
                        style={{
                            position: 'fixed',
                            inset: 0,
                            background: 'black'
                        }}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 0.5 }}
                        exit={{ opacity: 0 }}
                        onClick={close}
                    />

                    {/* Bottom sheet (app版ミラー): キーボードの上に持ち上がる */}
                    <motion.div
                        ref={sheetRef}
                        style={{
                            position: 'fixed',
                            bottom: 0,
                            left: 0,
                            right: 0,
                            backgroundColor: CssVar.contentBackground,
                            color: CssVar.contentText,
                            borderRadius: `${CssVar.round(1)} ${CssVar.round(1)} 0 0`,
                            display: 'flex',
                            flexDirection: 'column',
                            height: sheetHeight,
                            paddingBottom: keyboard.visible ? 0 : 'env(safe-area-inset-bottom)',
                            transition:
                                sheetDragHeight !== null
                                    ? 'none'
                                    : `height ${keyboard.duration > 0 ? keyboard.duration : 0.32}s cubic-bezier(0.22, 1, 0.36, 1)`
                        }}
                        initial={{ y: '100%' }}
                        animate={{ y: 0 }}
                        exit={{ y: '100%' }}
                        transition={{ type: 'tween', ease: [0.22, 1, 0.36, 1], duration: 0.15 }}
                        onClick={(e) => {
                            e.stopPropagation()
                            dismissKeyboard(e)
                        }}
                    >
                        {/* Handle */}
                        <div
                            onPointerDown={onHandlePointerDown}
                            onPointerMove={onHandlePointerMove}
                            onPointerUp={onHandlePointerUp}
                            onPointerCancel={onHandlePointerUp}
                            style={{
                                display: 'flex',
                                justifyContent: 'center',
                                padding: `${CssVar.space(3)} 0 ${CssVar.space(2)}`,
                                touchAction: 'none',
                                cursor: 'grab',
                                flexShrink: 0
                            }}
                        >
                            <div
                                style={{
                                    width: '36px',
                                    height: '5px',
                                    borderRadius: CssVar.round(0.5),
                                    backgroundColor: CssVar.divider
                                }}
                            />
                        </div>

                        {/* Search: カテゴリアイコン列の上。ここを上下に動かしてもシートサイズが変わる */}
                        <div
                            onPointerDown={onSearchPointerDown}
                            onPointerMove={onSearchPointerMove}
                            onPointerUp={onSearchPointerUp}
                            onPointerCancel={onSearchPointerUp}
                            style={{
                                padding: searchBoxFocused
                                    ? `${CssVar.space(3)} ${CssVar.space(3)} 0`
                                    : `${CssVar.space(1)} ${CssVar.space(3)} ${CssVar.space(3)}`,
                                flexShrink: 0,
                                touchAction: 'none',
                                cursor: 'grab'
                            }}
                        >
                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: CssVar.space(2),
                                    minHeight: '44px',
                                    padding: `0 ${CssVar.space(3)}`,
                                    borderRadius: CssVar.round(0.5),
                                    backgroundColor: `rgb(from ${CssVar.contentText} r g b / 0.06)`
                                }}
                            >
                                <MdSearch size={22} style={{ opacity: 0.5, flexShrink: 0 }} />
                                <input
                                    ref={searchInputRef}
                                    type="text"
                                    placeholder={t('searchPlaceholder')}
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                    onFocus={() => {
                                        if (searchDragPending.current) return
                                        expandSheetForSearch()
                                    }}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && displayEmojis.length > 0) {
                                            e.preventDefault()
                                            selectEmoji(displayEmojis[0])
                                            close()
                                        }
                                    }}
                                    style={{
                                        flex: 1,
                                        border: 'none',
                                        outline: 'none',
                                        background: 'transparent',
                                        color: CssVar.contentText,
                                        fontSize: '16px',
                                        lineHeight: '24px',
                                        cursor: 'text'
                                    }}
                                />
                                {query.length > 0 && (
                                    // mousedownによる検索欄のblur(=close)を防いでクリアだけ行う
                                    <span onMouseDown={(e) => e.preventDefault()} style={{ display: 'flex' }}>
                                        <IconButton
                                            onClick={() => setQuery('')}
                                            style={{ width: '28px', height: '28px', padding: 0 }}
                                        >
                                            <MdClose size={18} />
                                        </IconButton>
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* One-line emoji strip (キーボード表示中) */}
                        <HorizontalLayout
                            style={{
                                display: searchBoxFocused ? 'flex' : 'none',
                                alignItems: 'center',
                                overflowY: 'hidden',
                                boxSizing: 'border-box',
                                height: '48px',
                                minHeight: '48px',
                                padding: `0 ${CssVar.space(3)}`,
                                flexShrink: 0
                            }}
                        >
                            {displayEmojis.map((emoji) => (
                                <button
                                    key={emoji.imageURL}
                                    onMouseDown={() => selectEmoji(emoji)}
                                    style={{
                                        display: 'flex',
                                        justifyContent: 'center',
                                        alignItems: 'center',
                                        border: 'none',
                                        background: 'transparent',
                                        borderRadius: CssVar.round(0.5),
                                        cursor: 'pointer',
                                        width: '48px',
                                        height: '48px',
                                        padding: 0,
                                        flexShrink: 0,
                                        WebkitTapHighlightColor: 'transparent',
                                        contentVisibility: 'auto',
                                        containIntrinsicSize: '48px 48px'
                                    }}
                                >
                                    <CCImage
                                        src={emoji.imageURL}
                                        maxHeight={128}
                                        alt={emoji.shortcode}
                                        loading="lazy"
                                        style={{
                                            width: '32px',
                                            height: '32px'
                                        }}
                                    />
                                </button>
                            ))}
                            {displayEmojis.length === 0 && (
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        height: '48px',
                                        opacity: 0.4,
                                        fontSize: '16px',
                                        lineHeight: '24px',
                                        whiteSpace: 'nowrap'
                                    }}
                                >
                                    {query.length > 0 ? t('noMatchingEmojis') : t('noEmojis')}
                                </div>
                            )}
                        </HorizontalLayout>

                        {/* Tabs */}
                        <div
                            className={styles.packTabs}
                            onPointerDownCapture={(e) => {
                                if (e.currentTarget.scrollWidth > e.currentTarget.clientWidth) e.stopPropagation()
                            }}
                            style={{
                                display: searchBoxFocused ? 'none' : 'flex',
                                overflowX: 'auto',
                                gap: CssVar.space(1),
                                padding: `${CssVar.space(1)} ${CssVar.space(3)}`,
                                flexShrink: 0
                            }}
                        >
                            {query.length === 0 ? (
                                <TabButton
                                    selected={effectiveActiveTab === 0}
                                    onClick={() => {
                                        setActiveTab(0)
                                        gridRef.current?.scrollTo(0, 0)
                                    }}
                                >
                                    <MdAccessTime size={22} />
                                </TabButton>
                            ) : (
                                <TabButton selected>
                                    <MdSearch size={22} />
                                </TabButton>
                            )}

                            {emojiPackages.map((pkg, index) => (
                                <TabButton
                                    key={pkg.packageURL}
                                    selected={query.length === 0 && effectiveActiveTab === index + 1}
                                    onClick={() => {
                                        setQuery('')
                                        setActiveTab(index + 1)
                                        gridRef.current?.scrollTo(0, 0)
                                    }}
                                >
                                    <CCImage
                                        src={pkg.iconURL}
                                        maxHeight={128}
                                        style={{ width: '22px', height: '22px' }}
                                    />
                                </TabButton>
                            ))}
                        </div>

                        {/* Divider */}
                        <div
                            style={{
                                height: '1px',
                                backgroundColor: CssVar.divider,
                                margin: `${CssVar.space(2)} 0`
                            }}
                        />

                        {/* Emoji grid。見出しはリストの先頭に置き、スクロールで一緒に流す */}
                        <div
                            ref={gridRef}
                            style={{
                                display: searchBoxFocused ? 'none' : 'block',
                                flex: 1,
                                overflowY: 'auto',
                                overflowX: 'hidden',
                                padding: `0 ${CssVar.space(3)} ${CssVar.space(3)}`,
                                minHeight: 0
                            }}
                        >
                            <div
                                style={{
                                    // タブアイコンの左端(行の space(3) + ボタンの space(1))に揃える
                                    padding: `${CssVar.space(1)} 0 ${CssVar.space(2)} ${CssVar.space(1)}`,
                                    fontSize: '13px',
                                    lineHeight: '18px',
                                    fontWeight: 700,
                                    opacity: 0.6,
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: CssVar.space(1)
                                }}
                            >
                                {title}
                                {query.length === 0 && effectiveActiveTab > 0 && (
                                    <IconButton
                                        onClick={() =>
                                            updateEmojiPackage(emojiPackages[effectiveActiveTab - 1].packageURL)
                                        }
                                        style={{ width: '18px', height: '18px', padding: 0 }}
                                    >
                                        <MdCached size={16} />
                                    </IconButton>
                                )}
                            </div>
                            {rows.length === 0 ? (
                                <div
                                    style={{
                                        display: 'flex',
                                        justifyContent: 'center',
                                        alignItems: 'center',
                                        height: '100px',
                                        opacity: 0.4,
                                        fontSize: '14px'
                                    }}
                                >
                                    {query.length > 0
                                        ? t('noMatchingEmojis')
                                        : effectiveActiveTab === 0
                                          ? t('noRecentEmojis')
                                          : t('noEmojis')}
                                </div>
                            ) : (
                                rows.map((row, rowIndex) => (
                                    <VisibilityAuto
                                        key={rowIndex}
                                        style={{
                                            display: 'grid',
                                            gridTemplateColumns: `repeat(${cols}, 1fr)`,
                                            containIntrinsicHeight: '44px'
                                        }}
                                    >
                                        {row.map(({ emoji, span }) => (
                                            <button
                                                key={emoji.imageURL}
                                                onPointerDown={(e) => {
                                                    if (e.button !== 0) return
                                                    e.currentTarget.dataset.press = `${e.pointerId},${e.clientX},${e.clientY}`
                                                }}
                                                onPointerUp={(e) => {
                                                    if (e.button !== 0) return
                                                    const start = e.currentTarget.dataset.press
                                                    delete e.currentTarget.dataset.press
                                                    if (!start) return
                                                    const [pointerId, x, y] = start.split(',').map(Number)
                                                    if (pointerId !== e.pointerId) return
                                                    if (Math.hypot(e.clientX - x, e.clientY - y) > 10) return
                                                    selectEmoji(emoji)
                                                    searchInputRef.current?.blur()
                                                }}
                                                onPointerCancel={(e) => {
                                                    delete e.currentTarget.dataset.press
                                                }}
                                                onClick={(e) => {
                                                    e.preventDefault()
                                                }}
                                                style={{
                                                    display: 'flex',
                                                    justifyContent: 'center',
                                                    alignItems: 'center',
                                                    width: '100%',
                                                    gridColumn: span > 1 ? `span ${span}` : undefined,
                                                    aspectRatio: `${span} / 1`,
                                                    border: 'none',
                                                    background: 'transparent',
                                                    borderRadius: CssVar.round(0.5),
                                                    cursor: 'pointer',
                                                    padding: '4px',
                                                    WebkitTapHighlightColor: 'transparent'
                                                }}
                                            >
                                                <CCImage
                                                    src={emoji.imageURL}
                                                    maxHeight={128}
                                                    alt={emoji.shortcode}
                                                    loading="lazy"
                                                    style={{
                                                        width: 'auto',
                                                        height: 'auto',
                                                        maxWidth: '100%',
                                                        maxHeight: '28px'
                                                    }}
                                                />
                                            </button>
                                        ))}
                                    </VisibilityAuto>
                                ))
                            )}
                        </div>

                        {/* キーボードの裏まで背景を敷くスペーサ */}
                        <div
                            style={{
                                flexShrink: 0,
                                height: `${keyboard.height}px`,
                                transition: `height ${keyboard.duration}s cubic-bezier(0.22, 1, 0.36, 1)`
                            }}
                        />
                    </motion.div>
                </>
            </OverlaySurface>

            {/* デスクトップ: 開いたボタン(アンカー)の右下に出すPopover。アンカー未指定時は画面中央 */}
            {!isMobile && (
                <Popover
                    open={isOpen}
                    onClose={close}
                    anchor={anchorName ?? '--emoji-picker-unanchored'}
                    style={{
                        width: '380px',
                        maxWidth: '90vw',
                        height: '480px',
                        maxHeight: '90vh',
                        overflow: 'hidden',
                        padding: 0,
                        borderRadius: CssVar.round(2),
                        // アンカーが無いときはanchor()が解決できずtop/leftが無効になるため、明示的に画面中央へ
                        ...(anchorName ? {} : { top: 'calc(50% - 240px)', left: 'calc(50% - 190px)' })
                    }}
                >
                    {isOpen && (
                        <div
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                height: '100%',
                                overflow: 'hidden'
                            }}
                        >
                            {/* Search: カテゴリアイコン列の上 */}
                            <div
                                style={{
                                    padding: `${CssVar.space(2)} ${CssVar.space(3)} ${CssVar.space(1)}`,
                                    flexShrink: 0
                                }}
                            >
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: CssVar.space(1),
                                        minHeight: '36px',
                                        padding: `0 ${CssVar.space(2)}`,
                                        borderRadius: CssVar.round(0.5),
                                        backgroundColor: `rgb(from ${CssVar.contentText} r g b / 0.06)`
                                    }}
                                >
                                    <MdSearch size={18} style={{ opacity: 0.5, flexShrink: 0 }} />
                                    <input
                                        ref={searchInputRef}
                                        type="text"
                                        placeholder={t('searchPlaceholder')}
                                        value={query}
                                        onChange={(e) => {
                                            setQuery(e.target.value)
                                            setSelected(0)
                                        }}
                                        onFocus={() => {
                                            setSelected(0)
                                            setSearchBoxFocused(true)
                                        }}
                                        onBlur={() => setSearchBoxFocused(false)}
                                        onKeyDown={(e) => {
                                            if (!selectedEmoji) return
                                            if (e.key === 'Enter') {
                                                e.preventDefault()
                                                selectEmoji(selectedEmoji)
                                                close()
                                                return
                                            }
                                            let next: number
                                            if (e.key === 'ArrowLeft') {
                                                next = Math.max(selected - 1, 0)
                                            } else if (e.key === 'ArrowRight') {
                                                next = Math.min(selected + 1, displayEmojis.length - 1)
                                            } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                                                const rowIndex = rows.findIndex((row) =>
                                                    row.some((cell) => cell.index === selected)
                                                )
                                                const row = rows[rowIndex]
                                                const target = rows[rowIndex + (e.key === 'ArrowDown' ? 1 : -1)]
                                                if (target) {
                                                    // selected ± cols にはしない: 横長絵文字が複数列を取るので、行ごとにセル数が違う
                                                    const col = row
                                                        .slice(0, selected - row[0].index)
                                                        .reduce((n, cell) => n + cell.span, 0)
                                                    let end = 0
                                                    next = (
                                                        target.find((cell) => (end += cell.span) > col) ??
                                                        target[target.length - 1]
                                                    ).index
                                                } else {
                                                    next = e.key === 'ArrowDown' ? displayEmojis.length - 1 : 0
                                                }
                                            } else {
                                                return
                                            }
                                            e.preventDefault()
                                            setSelected(next)
                                            gridRef.current
                                                ?.querySelectorAll('button')
                                                .item(next)
                                                .scrollIntoView({ block: 'nearest' })
                                        }}
                                        style={{
                                            flex: 1,
                                            border: 'none',
                                            outline: 'none',
                                            background: 'transparent',
                                            color: CssVar.contentText,
                                            fontSize: '14px',
                                            lineHeight: '20px',
                                            cursor: 'text'
                                        }}
                                    />
                                    {query.length > 0 && (
                                        <span onMouseDown={(e) => e.preventDefault()} style={{ display: 'flex' }}>
                                            <IconButton
                                                onClick={() => {
                                                    setQuery('')
                                                    setSelected(0)
                                                }}
                                                style={{ width: '24px', height: '24px', padding: 0 }}
                                            >
                                                <MdClose size={16} />
                                            </IconButton>
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Tabs */}
                            <div
                                className={styles.packTabs}
                                style={{
                                    display: 'flex',
                                    overflowX: 'auto',
                                    gap: CssVar.space(1),
                                    padding: `${CssVar.space(1)} ${CssVar.space(3)}`,
                                    flexShrink: 0
                                }}
                            >
                                {query.length === 0 ? (
                                    <TabButton
                                        selected={effectiveActiveTab === 0}
                                        onClick={() => {
                                            setActiveTab(0)
                                            setSelected(0)
                                            gridRef.current?.scrollTo(0, 0)
                                        }}
                                    >
                                        <MdAccessTime size={22} />
                                    </TabButton>
                                ) : (
                                    <TabButton selected>
                                        <MdSearch size={22} />
                                    </TabButton>
                                )}

                                {emojiPackages.map((pkg, index) => (
                                    <TabButton
                                        key={pkg.packageURL}
                                        selected={query.length === 0 && effectiveActiveTab === index + 1}
                                        onClick={() => {
                                            setQuery('')
                                            setActiveTab(index + 1)
                                            setSelected(0)
                                            gridRef.current?.scrollTo(0, 0)
                                        }}
                                    >
                                        <CCImage
                                            src={pkg.iconURL}
                                            maxHeight={128}
                                            alt={pkg.name}
                                            style={{ width: '22px', height: '22px' }}
                                        />
                                    </TabButton>
                                ))}
                            </div>

                            {/* Divider */}
                            <div
                                style={{
                                    height: '1px',
                                    backgroundColor: CssVar.divider,
                                    margin: `${CssVar.space(2)} 0`
                                }}
                            />

                            {/* Emoji grid。見出しはリストの先頭に置き、スクロールで一緒に流す */}
                            <div
                                ref={gridRef}
                                style={{
                                    flex: 1,
                                    overflowY: 'auto',
                                    overflowX: 'hidden',
                                    padding: `0 ${CssVar.space(3)} ${CssVar.space(3)}`,
                                    minHeight: 0
                                }}
                            >
                                <div
                                    style={{
                                        // タブアイコンの左端(行の space(3) + ボタンの space(1))に揃える
                                        padding: `${CssVar.space(1)} 0 ${CssVar.space(2)} ${CssVar.space(1)}`,
                                        fontSize: '13px',
                                        lineHeight: '18px',
                                        fontWeight: 700,
                                        opacity: 0.6,
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: CssVar.space(1)
                                    }}
                                >
                                    {title}
                                    {query.length === 0 && effectiveActiveTab > 0 && (
                                        <IconButton
                                            onClick={() =>
                                                updateEmojiPackage(emojiPackages[effectiveActiveTab - 1].packageURL)
                                            }
                                            style={{ width: '18px', height: '18px', padding: 0 }}
                                        >
                                            <MdCached size={16} />
                                        </IconButton>
                                    )}
                                </div>
                                {rows.length === 0 ? (
                                    <div
                                        style={{
                                            display: 'flex',
                                            justifyContent: 'center',
                                            alignItems: 'center',
                                            height: '100px',
                                            opacity: 0.4,
                                            fontSize: '14px'
                                        }}
                                    >
                                        {query.length > 0
                                            ? t('noMatchingEmojis')
                                            : effectiveActiveTab === 0
                                              ? t('noRecentEmojis')
                                              : t('noEmojis')}
                                    </div>
                                ) : (
                                    rows.map((row, rowIndex) => (
                                        <VisibilityAuto
                                            key={rowIndex}
                                            style={{
                                                display: 'grid',
                                                gridTemplateColumns: `repeat(${cols}, 1fr)`,
                                                containIntrinsicHeight: '44px'
                                            }}
                                        >
                                            {row.map(({ emoji, span, index }) => (
                                                <button
                                                    key={emoji.imageURL}
                                                    className={styles.cell}
                                                    data-selected={
                                                        searchBoxFocused && selected === index ? true : undefined
                                                    }
                                                    onClick={() => selectEmoji(emoji)}
                                                    style={{
                                                        display: 'flex',
                                                        justifyContent: 'center',
                                                        alignItems: 'center',
                                                        width: '100%',
                                                        gridColumn: span > 1 ? `span ${span}` : undefined,
                                                        aspectRatio: `${span} / 1`,
                                                        border: 'none',
                                                        borderRadius: CssVar.round(0.5),
                                                        cursor: 'pointer',
                                                        padding: '4px',
                                                        WebkitTapHighlightColor: 'transparent'
                                                    }}
                                                    onMouseOver={() => setSelected(index)}
                                                >
                                                    <CCImage
                                                        src={emoji.imageURL}
                                                        maxHeight={128}
                                                        alt={emoji.shortcode}
                                                        loading="lazy"
                                                        style={{
                                                            width: 'auto',
                                                            height: 'auto',
                                                            maxWidth: '100%',
                                                            maxHeight: '28px'
                                                        }}
                                                    />
                                                </button>
                                            ))}
                                        </VisibilityAuto>
                                    ))
                                )}
                            </div>

                            {/* Divider */}
                            <div
                                style={{
                                    height: '1px',
                                    backgroundColor: CssVar.divider,
                                    flexShrink: 0
                                }}
                            />

                            {/* Hover preview + add emojis */}
                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: CssVar.space(1),
                                    padding: `${CssVar.space(1)} ${CssVar.space(2)}`,
                                    height: '52px',
                                    flexShrink: 0
                                }}
                            >
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: CssVar.space(1),
                                        minWidth: 0
                                    }}
                                >
                                    {selectedEmoji && (
                                        <>
                                            <CCImage
                                                src={selectedEmoji.imageURL}
                                                maxHeight={128}
                                                alt={selectedEmoji.shortcode}
                                                style={{
                                                    width: '28px',
                                                    height: '28px',
                                                    flexShrink: 0
                                                }}
                                            />
                                            <span
                                                style={{
                                                    fontSize: '12px',
                                                    opacity: 0.6,
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis',
                                                    whiteSpace: 'nowrap'
                                                }}
                                            >
                                                :{selectedEmoji.shortcode}:
                                            </span>
                                        </>
                                    )}
                                </div>
                                <Button
                                    variant="outlined"
                                    onClick={() => {
                                        close()
                                        navigate('/settings/emoji')
                                    }}
                                    style={{ flexShrink: 0 }}
                                >
                                    {t('addEmojis')}
                                </Button>
                            </div>
                        </div>
                    )}
                </Popover>
            )}
        </EmojiPickerContext.Provider>
    )
}

// ---- Tab button ----

const TabButton = (props: { selected?: boolean; onClick?: () => void; children: React.ReactNode }) => {
    return (
        <button
            onClick={props.onClick}
            style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                minWidth: '36px',
                minHeight: '36px',
                padding: CssVar.space(1),
                border: 'none',
                background: props.selected ? `rgb(from ${CssVar.contentText} r g b / 0.12)` : 'transparent',
                borderRadius: CssVar.round(0.5),
                cursor: 'pointer',
                color: CssVar.contentText,
                flexShrink: 0,
                WebkitTapHighlightColor: 'transparent'
            }}
        >
            {props.children}
            {props.selected && (
                <span
                    style={{
                        position: 'absolute',
                        left: '25%',
                        right: '25%',
                        bottom: '2px',
                        height: '3px',
                        borderRadius: '2px',
                        background: CssVar.uiBackground,
                        pointerEvents: 'none'
                    }}
                />
            )}
        </button>
    )
}

// ---- Hook ----

export const useEmojiPicker = (): EmojiPickerState => {
    const ctx = useContext(EmojiPickerContext)
    if (!ctx) {
        throw new Error('useEmojiPicker must be used within an EmojiPickerProvider')
    }
    return ctx
}
