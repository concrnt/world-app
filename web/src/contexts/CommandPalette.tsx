import { type ReactNode, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { motion } from 'motion/react'
import { MdClose, MdSearch, MdTag, MdTravelExplore } from 'react-icons/md'
import { SiActivitypub, SiBluesky } from 'react-icons/si'
import { Avatar, Divider, IconButton, List, ListItem, OverlaySurface, Text, TextField } from '@concrnt/ui'

import { IsCCID } from '@concrnt/client'
import { CssVar } from '../types/Theme'
import { type CommunityHit, type UserHit, fetchSearch } from '../components/SearchExplorer'
import { useClient } from './Client'
import { currentPostContext } from './PostContext'
import { QueryResolveError, resolveQueryTarget } from '../lib/query'
import { Schemas, postPath, profilePath } from '@concrnt/worldlib'

// v1(concrnt-world)のCommandPaletteのweb移植。Ctrl/Cmd+Kでクイックスイッチャーを開き、
// 先頭の「照会」行(入力をcckv:// / CCID / 共有URLとして解決)と
// crawlerのコミュニティ/ユーザー検索結果を矢印キー+Enterで選んで遷移する。
// 入力が空の間は、最近ここから開いたものと表示中のリスト(ホームのみ)の中身を並べる

const CommandPaletteContext = createContext<{ open: (fromMenu?: boolean) => void }>({ open: () => {} })

export const useCommandPalette = () => useContext(CommandPaletteContext)

interface Props {
    children: ReactNode
}

// 入力が空のときに並べる行(最近開いたもの・表示中リストの中身)
interface Entry {
    kind: 'timeline' | 'user'
    // timelineはURI、userはCCID
    id: string
    name: string
    avatar?: string
    hint?: string
}

const RECENT_STORAGE_KEY = 'commandPalette:recent'

const loadRecents = (): Entry[] => JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY) ?? '[]')

const remember = (entry: Entry): void => {
    localStorage.setItem(
        RECENT_STORAGE_KEY,
        JSON.stringify([entry, ...loadRecents().filter((e) => e.kind !== entry.kind || e.id !== entry.id)].slice(0, 10))
    )
}

interface Results {
    communities: CommunityHit[] | null
    users: UserHit[] | null
}

export const CommandPaletteProvider = (props: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'contexts.commandPalette' })
    const navigate = useNavigate()
    const { client } = useClient()

    const [open, setOpen] = useState(false)
    const [fromMenu, setFromMenu] = useState(false)
    const [query, setQuery] = useState('')
    const [results, setResults] = useState<Results | undefined>(undefined)
    const [selectedIndex, setSelectedIndex] = useState(0)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [recents, setRecents] = useState<Entry[]>([])
    const [list, setList] = useState<{ title: string; entries: Entry[] } | null>(null)
    const listRef = useRef<HTMLDivElement>(null)

    const reset = (): void => {
        setOpen(false)
        setQuery('')
        setResults(undefined)
        setSelectedIndex(0)
        setError(null)
        setList(null)
    }

    const value = useMemo(
        () => ({
            open: (fromMenu = false) => {
                setFromMenu(fromMenu)
                setRecents(loadRecents())
                setOpen(true)
            }
        }),
        []
    )

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent): void => {
            if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
                e.preventDefault()
                setFromMenu(false)
                setRecents(loadRecents())
                setOpen(true)
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [])

    useEffect(() => {
        if (!open) return
        const listUri = currentPostContext().list
        if (!listUri) return
        let cancelled = false
        void (async () => {
            const pin = (await client.pinnedLists.value()).find((pin) => pin.uri === listUri)
            const list = await pin?.list.value()
            if (!list) return
            const entries = await Promise.all(
                (await list.entries.value()).map(async (entry): Promise<Entry | null> => {
                    const href: string | undefined = entry.value?.href
                    if (!href) return null
                    switch (entry.value.schema) {
                        case Schemas.userTimeline: {
                            // cckv://<ccid>/concrnt.world/profiles/<profile>/home-timeline
                            const ccid = href.split('/')[2]
                            const user = await client.getUser(ccid).catch(() => null)
                            if (!user) return null
                            return {
                                kind: 'user',
                                id: ccid,
                                name: user.profile.username ?? 'Anonymous',
                                avatar: user.profile.avatar
                            }
                        }
                        case Schemas.communityTimeline:
                        case Schemas.apInboxTimeline: {
                            const timeline = await client.getTimeline(href).catch(() => null)
                            if (!timeline) return null
                            return { kind: 'timeline', id: href, name: timeline.shortname?.trim() || timeline.name }
                        }
                        default:
                            return null
                    }
                })
            )
            if (cancelled) return
            setList({ title: list.title, entries: entries.filter((e) => e !== null) })
        })()
        return () => {
            cancelled = true
        }
    }, [open, client])

    useEffect(() => {
        if (!query) return
        let cancelled = false
        const timer = setTimeout(() => {
            void Promise.all([fetchSearch('communities', { q: query }), fetchSearch('users', { q: query })]).then(
                ([c, u]) => {
                    if (cancelled) return
                    setResults({ communities: c?.hits ?? null, users: u?.hits ?? null })
                    setSelectedIndex(0)
                }
            )
        }, 200)
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [query])

    const communities = results?.communities ?? []
    const users = results?.users ?? []
    const input = query.trim()
    // 照会できる形(CCID / cckv:// / 共有URL等のhttp(s)://)のときだけ照会行を出す
    const queryable = IsCCID(input) || /^(cckv|https?):\/\//.test(input)
    const bskyUrl = input.match(/^https:\/\/bsky\.app\/profile\/([^/?#]+)(?:\/post\/([^/?#]+))?/)
    // 先頭に並べる照会行。照会先ごとに1行
    const rows: ('bsky' | 'concrnt' | 'ap')[] =
        input.startsWith('at://') || bskyUrl
            ? ['bsky']
            : [...(queryable ? (['concrnt'] as const) : []), ...(input.startsWith('https://') ? (['ap'] as const) : [])]
    const offset = rows.length
    const defaults = [...recents, ...(list?.entries ?? [])]
    const total = query ? offset + communities.length + users.length : defaults.length
    const unavailable = results !== undefined && results.communities === null && results.users === null

    const go = async (index: number): Promise<void> => {
        const row = rows[index]
        if (row === 'bsky') {
            navigate(
                '/bluesky/view/' +
                    encodeURIComponent(
                        bskyUrl
                            ? bskyUrl[2]
                                ? `at://${bskyUrl[1]}/app.bsky.feed.post/${bskyUrl[2]}`
                                : bskyUrl[1]
                            : input
                    )
            )
        } else if (row === 'ap') {
            navigate('/activitypub/view/' + encodeURIComponent(input))
        } else if (row === 'concrnt') {
            if (busy) return
            setBusy(true)
            setError(null)
            try {
                const target = await resolveQueryTarget(client, query)
                switch (target.kind) {
                    case 'profile':
                        navigate(profilePath(target.ccid, target.profileName, undefined, target.hint))
                        void client.getUser(target.ccid, target.hint).then((user) =>
                            remember({
                                kind: 'user',
                                id: target.ccid,
                                name: user?.profile.username ?? 'Anonymous',
                                avatar: user?.profile.avatar,
                                hint: target.hint
                            })
                        )
                        break
                    case 'post':
                        navigate(postPath(target.uri, undefined, target.hint))
                        break
                    case 'timeline':
                        navigate('/timeline/' + encodeURIComponent(target.uri))
                        void client
                            .getTimeline(target.uri)
                            .then((timeline) =>
                                remember({ kind: 'timeline', id: target.uri, name: timeline?.name ?? target.uri })
                            )
                        break
                    case 'list':
                        navigate('/lists/' + encodeURIComponent(target.uri))
                        break
                    case 'apView':
                        navigate('/activitypub/view/' + encodeURIComponent(target.uri))
                        break
                    case 'bskyView':
                        navigate('/bluesky/view/' + encodeURIComponent(target.uri))
                        break
                }
            } catch (e) {
                setError(e instanceof QueryResolveError ? t(e.reason) : t('failed', { error: String(e) }))
                return
            } finally {
                setBusy(false)
            }
        } else {
            let entry: Entry | undefined = defaults[index]
            if (query) {
                const community = communities[index - offset]
                const user = users[index - offset - communities.length]
                if (community) entry = { kind: 'timeline', id: community.cckv, name: community.name }
                else if (user)
                    entry = {
                        kind: 'user',
                        id: user.ccid,
                        name: user.username ?? 'Anonymous',
                        avatar: user.avatar,
                        // 自ドメインが未知のユーザーでも解決できるよう、所在サーバーをhintとして運ぶ
                        hint: user.sourceServer
                    }
            }
            if (!entry) return
            remember(entry)
            navigate(
                entry.kind === 'timeline'
                    ? '/timeline/' + encodeURIComponent(entry.id)
                    : profilePath(entry.id) + (entry.hint ? '?hint=' + encodeURIComponent(entry.hint) : '')
            )
        }
        reset()
    }

    // 選択行が見える位置までスクロール
    useEffect(() => {
        listRef.current
            ?.querySelector<HTMLElement>(`[data-index="${selectedIndex}"]`)
            ?.scrollIntoView({ block: 'nearest' })
    }, [selectedIndex])

    const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
        if (e.nativeEvent.isComposing) return
        switch (e.key) {
            case 'Escape':
                e.preventDefault()
                reset()
                break
            case 'ArrowUp':
                e.preventDefault()
                if (total > 0) setSelectedIndex((selectedIndex - 1 + total) % total)
                break
            case 'ArrowDown':
                e.preventDefault()
                if (total > 0) setSelectedIndex((selectedIndex + 1) % total)
                break
            case 'Enter':
                e.preventDefault()
                if (total > 0) void go(selectedIndex)
                break
        }
    }

    const selectedStyle = {
        backgroundColor: `rgb(from ${CssVar.contentLink} r g b / 0.15)`,
        borderRadius: CssVar.round(1)
    }

    const renderEntry = (entry: Entry, index: number, removable: boolean) => (
        <div
            key={entry.kind + ':' + entry.id}
            data-index={index}
            style={selectedIndex === index ? selectedStyle : undefined}
        >
            <ListItem
                startIcon={
                    entry.kind === 'user' ? (
                        <Avatar
                            ccid={entry.id}
                            src={entry.avatar}
                            style={{ width: 24, height: 24, borderRadius: '4px' }}
                        />
                    ) : (
                        <MdTag size={20} />
                    )
                }
                secondaryAction={
                    removable && (
                        <IconButton
                            onClick={() => {
                                const next = recents.filter((e) => e !== entry)
                                localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next))
                                setRecents(next)
                                setSelectedIndex(0)
                            }}
                        >
                            <MdClose size={18} />
                        </IconButton>
                    )
                }
                onClick={() => void go(index)}
            >
                <Text style={ellipsis}>{entry.name}</Text>
            </ListItem>
        </div>
    )

    return (
        <CommandPaletteContext.Provider value={value}>
            {props.children}
            <OverlaySurface open={open} onClose={reset}>
                <motion.div
                    style={{ position: 'fixed', inset: 0, backgroundColor: 'black' }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 0.5 }}
                    exit={{ opacity: 0 }}
                />
                <div
                    data-testid="command-palette"
                    style={{
                        position: 'fixed',
                        inset: 0,
                        display: 'flex',
                        justifyContent: 'center',
                        alignItems: 'flex-start'
                    }}
                    onClick={reset}
                >
                    <motion.div
                        style={{
                            marginTop: '15vh',
                            width: 'min(700px, 90vw)',
                            maxHeight: '60vh',
                            display: 'flex',
                            flexDirection: 'column',
                            backgroundColor: CssVar.contentBackground,
                            color: CssVar.contentText,
                            borderRadius: CssVar.round(1),
                            padding: CssVar.space(1),
                            boxSizing: 'border-box',
                            position: 'relative'
                        }}
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        {fromMenu && (
                            <Text
                                variant="caption"
                                style={{
                                    position: 'absolute',
                                    bottom: `calc(100% + ${CssVar.space(0.5)})`,
                                    right: 0,
                                    padding: `0 ${CssVar.space(1)}`,
                                    fontSize: '0.7rem',
                                    backgroundColor: `rgb(from ${CssVar.contentBackground} r g b / 0.3)`,
                                    backdropFilter: 'blur(4px)',
                                    borderRadius: CssVar.round(1)
                                }}
                            >
                                {t('tipShortcut')}
                            </Text>
                        )}
                        <div style={{ display: 'flex', alignItems: 'center', gap: CssVar.space(1) }}>
                            <MdSearch size={24} style={{ flexShrink: 0, opacity: 0.6 }} />
                            <TextField
                                autofocus
                                value={query}
                                placeholder={t('placeholder')}
                                onChange={(e) => {
                                    setQuery(e.target.value)
                                    setError(null)
                                    if (!e.target.value) {
                                        setResults(undefined)
                                        setSelectedIndex(0)
                                    }
                                }}
                                onKeyDown={onInputKeyDown}
                            />
                        </div>
                        {(offset > 0 || results !== undefined || total > 0) && (
                            <Divider style={{ margin: `${CssVar.space(1)} 0` }} />
                        )}
                        <div ref={listRef} style={{ overflowY: 'auto', minHeight: 0 }}>
                            {!query && recents.length > 0 && (
                                <>
                                    <Text variant="caption" style={{ padding: `0 ${CssVar.space(1)}`, opacity: 0.6 }}>
                                        {t('recent')}
                                    </Text>
                                    <List dense>{recents.map((entry, i) => renderEntry(entry, i, true))}</List>
                                </>
                            )}
                            {!query && list && list.entries.length > 0 && (
                                <>
                                    <Text variant="caption" style={{ padding: `0 ${CssVar.space(1)}`, opacity: 0.6 }}>
                                        {list.title}
                                    </Text>
                                    <List dense>
                                        {list.entries.map((entry, i) => renderEntry(entry, recents.length + i, false))}
                                    </List>
                                </>
                            )}
                            {offset > 0 && (
                                <List dense>
                                    {rows.map((row, i) => (
                                        <div
                                            key={row}
                                            data-index={i}
                                            style={selectedIndex === i ? selectedStyle : undefined}
                                        >
                                            <ListItem
                                                startIcon={
                                                    row === 'bsky' ? (
                                                        <SiBluesky size={20} />
                                                    ) : row === 'ap' ? (
                                                        <SiActivitypub size={20} />
                                                    ) : (
                                                        <MdTravelExplore size={20} />
                                                    )
                                                }
                                                onClick={() => void go(i)}
                                            >
                                                <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                                                    <Text style={ellipsis}>
                                                        {row === 'bsky'
                                                            ? t('queryBluesky')
                                                            : row === 'ap'
                                                              ? t('queryActivitypub')
                                                              : busy
                                                                ? t('resolving')
                                                                : t('query')}
                                                    </Text>
                                                    {row === 'concrnt' && error && (
                                                        <Text
                                                            variant="caption"
                                                            style={{ color: 'red', wordBreak: 'break-all' }}
                                                        >
                                                            {error}
                                                        </Text>
                                                    )}
                                                </div>
                                            </ListItem>
                                        </div>
                                    ))}
                                </List>
                            )}
                            {unavailable && (
                                <Text variant="caption" style={{ padding: CssVar.space(1) }}>
                                    {t('unavailable')}
                                </Text>
                            )}
                            {results !== undefined && !unavailable && total === offset && (
                                <Text variant="caption" style={{ padding: CssVar.space(1) }}>
                                    {t('noResults')}
                                </Text>
                            )}
                            {communities.length > 0 && (
                                <>
                                    <Text variant="caption" style={{ padding: `0 ${CssVar.space(1)}`, opacity: 0.6 }}>
                                        {t('communities')}
                                    </Text>
                                    <List dense>
                                        {communities.map((c, i) => (
                                            <div
                                                key={c.id}
                                                data-index={i + offset}
                                                style={selectedIndex === i + offset ? selectedStyle : undefined}
                                            >
                                                <ListItem
                                                    startIcon={<MdTag size={20} />}
                                                    onClick={() => void go(i + offset)}
                                                >
                                                    <div
                                                        style={{
                                                            display: 'flex',
                                                            flexDirection: 'column',
                                                            minWidth: 0
                                                        }}
                                                    >
                                                        <Text style={ellipsis}>{c.name}</Text>
                                                        {c.description && (
                                                            <Text
                                                                variant="caption"
                                                                style={{ ...ellipsis, opacity: 0.6 }}
                                                            >
                                                                {c.description}
                                                            </Text>
                                                        )}
                                                    </div>
                                                </ListItem>
                                            </div>
                                        ))}
                                    </List>
                                </>
                            )}
                            {users.length > 0 && (
                                <>
                                    <Text variant="caption" style={{ padding: `0 ${CssVar.space(1)}`, opacity: 0.6 }}>
                                        {t('users')}
                                    </Text>
                                    <List dense>
                                        {users.map((u, i) => {
                                            const index = offset + communities.length + i
                                            return (
                                                <div
                                                    key={u.id}
                                                    data-index={index}
                                                    style={selectedIndex === index ? selectedStyle : undefined}
                                                >
                                                    <ListItem
                                                        startIcon={
                                                            <Avatar
                                                                ccid={u.ccid}
                                                                src={u.avatar}
                                                                style={{ width: 24, height: 24, borderRadius: '4px' }}
                                                            />
                                                        }
                                                        onClick={() => void go(index)}
                                                    >
                                                        <Text style={ellipsis}>{u.username ?? 'Anonymous'}</Text>
                                                    </ListItem>
                                                </div>
                                            )
                                        })}
                                    </List>
                                </>
                            )}
                        </div>
                    </motion.div>
                </div>
            </OverlaySurface>
        </CommandPaletteContext.Provider>
    )
}

const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const
