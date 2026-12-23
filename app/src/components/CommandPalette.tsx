import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { motion } from 'motion/react'
import { MdClose, MdSearch, MdTag, MdTravelExplore } from 'react-icons/md'
import { SiActivitypub, SiBluesky } from 'react-icons/si'
import { Avatar, Divider, IconButton, List, ListItem, Text, TextField } from '@concrnt/ui'

import { IsCCID } from '@concrnt/client'
import { CssVar } from '../types/Theme'
import { type CommunityHit, type UserHit, fetchSearch } from './SearchExplorer'
import { useClient } from '../contexts/Client'
import { useKeyboard } from '../contexts/Keyboard'
import { currentPostContext } from '../contexts/PostContext'
import { Schemas } from '@concrnt/worldlib'
import { QueryResolveError, resolveQueryTarget } from '../lib/query'
import type { StackLayoutRef } from '../layouts/Stack'
import { TimelineView } from '../views/Timeline'
import { ProfileView } from '../views/Profile'
import { PostView } from '../views/Post'
import { ListView } from '../views/List'
import { ApView } from '../views/ApView'
import { BskyView } from '../views/BskyView'
import { InvitationView } from '../views/Invitation'

// web/src/contexts/CommandPalette.tsx のapp版。MainViewがOverlaySurfaceの中に置く(開くたびにマウントされる)。
// 先頭の「照会」行(入力をcckv:// / CCID / 共有URLとして解決)と
// crawlerのコミュニティ/ユーザー検索結果から選んでスタックに積む。
// 入力が空の間は、最近ここから開いたものと表示中のリスト(ホームのみ)の中身を並べる

interface Props {
    // 空でなければ開いた時点で照会する(ディープリンク等の解決に失敗した理由をここで見せるため)
    initialQuery: string
    // メニューから開いたとき、FABのドラッグでも開けることを案内する
    tip: boolean
    onClose: () => void
    stack: StackLayoutRef | null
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

export const CommandPalette = (props: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'contexts.commandPalette' })
    const { client } = useClient()
    const keyboard = useKeyboard()

    const [query, setQuery] = useState(props.initialQuery)
    const [results, setResults] = useState<Results | undefined>(undefined)
    const [selectedIndex, setSelectedIndex] = useState(0)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [recents, setRecents] = useState(loadRecents)
    const [list, setList] = useState<{ title: string; entries: Entry[] } | null>(null)
    const listRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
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
    }, [client])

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
            props.stack?.push(
                <BskyView
                    uri={
                        bskyUrl
                            ? bskyUrl[2]
                                ? `at://${bskyUrl[1]}/app.bsky.feed.post/${bskyUrl[2]}`
                                : bskyUrl[1]
                            : input
                    }
                />
            )
        } else if (row === 'ap') {
            props.stack?.push(<ApView uri={input} />)
        } else if (row === 'concrnt') {
            if (busy) return
            setBusy(true)
            setError(null)
            try {
                const target = await resolveQueryTarget(client, query)
                switch (target.kind) {
                    case 'profile':
                        props.stack?.push(
                            <ProfileView ccid={target.ccid} profileName={target.profileName} hint={target.hint} />
                        )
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
                        props.stack?.push(<PostView uri={target.uri} />)
                        break
                    case 'timeline':
                        props.stack?.push(<TimelineView uri={target.uri} />)
                        void client
                            .getTimeline(target.uri)
                            .then((timeline) =>
                                remember({ kind: 'timeline', id: target.uri, name: timeline?.name ?? target.uri })
                            )
                        break
                    case 'list':
                        props.stack?.push(<ListView uri={target.uri} />)
                        break
                    case 'apView':
                        props.stack?.push(<ApView uri={target.uri} />)
                        break
                    case 'bskyView':
                        props.stack?.push(<BskyView uri={target.uri} />)
                        break
                    case 'invitation':
                        props.stack?.push(
                            <InvitationView
                                client={client}
                                uri={target.uri}
                                hint={target.hint}
                                onBack={() => props.stack?.pop()}
                            />,
                            { allowGuest: true }
                        )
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
            props.stack?.push(
                entry.kind === 'timeline' ? (
                    <TimelineView uri={entry.id} />
                ) : (
                    <ProfileView ccid={entry.id} hint={entry.hint} />
                )
            )
        }
        props.onClose()
    }

    useEffect(() => {
        // 照会中表示のsetStateが走るだけで、マウント時に一度きりなので連鎖レンダーにはならない
        // oxlint-disable-next-line react/set-state-in-effect
        if (rows.includes('concrnt')) void go(rows.indexOf('concrnt'))
        // マウント時に一度だけ
        // oxlint-disable-next-line react-hooks/exhaustive-deps
    }, [])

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
                props.onClose()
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
        <>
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
                onClick={props.onClose}
            >
                <motion.div
                    style={{
                        marginTop: 'calc(env(safe-area-inset-top) + 5vw)',
                        width: 'min(700px, 90vw)',
                        maxHeight: keyboard.visible
                            ? `calc(100dvh - env(safe-area-inset-top) - 5vw - ${keyboard.height}px - ${CssVar.space(2)})`
                            : 'calc(100dvh - (env(safe-area-inset-top) + 5vw) * 2)',
                        transition: `max-height ${keyboard.duration}s cubic-bezier(0.22, 1, 0.36, 1)`,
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
                    {props.tip && (
                        <Text
                            variant="caption"
                            style={{
                                position: 'absolute',
                                bottom: `calc(100% + ${CssVar.space(1)})`,
                                right: 0,
                                padding: `0 ${CssVar.space(1)}`,
                                fontSize: '0.7rem',
                                backgroundColor: `rgb(from ${CssVar.contentBackground} r g b / 0.3)`,
                                backdropFilter: 'blur(4px)',
                                borderRadius: CssVar.round(1)
                            }}
                        >
                            {t('tipFab')}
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
                                                        <Text variant="caption" style={{ ...ellipsis, opacity: 0.6 }}>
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
        </>
    )
}

const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const
