import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { motion } from 'motion/react'
import { MdSearch, MdTag, MdTravelExplore } from 'react-icons/md'
import { Avatar, Divider, List, ListItem, Text, TextField } from '@concrnt/ui'

import { IsCCID } from '@concrnt/client'
import { CssVar } from '../types/Theme'
import { type CommunityHit, type UserHit, fetchSearch } from './SearchExplorer'
import { useClient } from '../contexts/Client'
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
// crawlerのコミュニティ/ユーザー検索結果から選んでスタックに積む

interface Props {
    // 空でなければ開いた時点で照会する(ディープリンク等の解決に失敗した理由をここで見せるため)
    initialQuery: string
    // メニューから開いたとき、FABのドラッグでも開けることを案内する
    tip: boolean
    onClose: () => void
    stack: StackLayoutRef | null
}

interface Results {
    communities: CommunityHit[] | null
    users: UserHit[] | null
}

export const CommandPalette = (props: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'contexts.commandPalette' })
    const { client } = useClient()

    const [query, setQuery] = useState(props.initialQuery)
    const [results, setResults] = useState<Results | undefined>(undefined)
    const [selectedIndex, setSelectedIndex] = useState(0)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const listRef = useRef<HTMLDivElement>(null)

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
    // 照会できる形(CCID / cckv:// / 共有URL等のhttp(s)://)のときだけ先頭(index 0)に照会行を出す
    const queryable = IsCCID(query.trim()) || /^(cckv|https?):\/\//.test(query.trim())
    const offset = queryable ? 1 : 0
    const total = query ? offset + communities.length + users.length : 0
    const unavailable = results !== undefined && results.communities === null && results.users === null

    const go = async (index: number): Promise<void> => {
        if (queryable && index === 0) {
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
                        break
                    case 'post':
                        props.stack?.push(<PostView uri={target.uri} />)
                        break
                    case 'timeline':
                        props.stack?.push(<TimelineView uri={target.uri} />)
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
        } else if (index - offset < communities.length) {
            props.stack?.push(<TimelineView uri={communities[index - offset].cckv} />)
        } else {
            const user = users[index - offset - communities.length]
            if (!user) return
            // 自ドメインが未知のユーザーでも解決できるよう、所在サーバーをhintとして運ぶ
            props.stack?.push(<ProfileView ccid={user.ccid} hint={user.sourceServer} />)
        }
        props.onClose()
    }

    useEffect(() => {
        // 照会中表示のsetStateが走るだけで、マウント時に一度きりなので連鎖レンダーにはならない
        // oxlint-disable-next-line react/set-state-in-effect
        if (queryable) void go(0)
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
                        marginTop: 'calc(env(safe-area-inset-top) + 5rem)',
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
                    {props.tip && (
                        <div
                            style={{
                                position: 'absolute',
                                bottom: '100%',
                                right: 0,
                                paddingBottom: CssVar.space(0.5),
                                fontSize: '0.7rem',
                                color: 'black'
                            }}
                        >
                            {t('tipFab')}
                        </div>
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
                    {(queryable || results !== undefined) && <Divider style={{ margin: `${CssVar.space(1)} 0` }} />}
                    <div ref={listRef} style={{ overflowY: 'auto', minHeight: 0 }}>
                        {queryable && (
                            <List dense>
                                <div data-index={0} style={selectedIndex === 0 ? selectedStyle : undefined}>
                                    <ListItem startIcon={<MdTravelExplore size={20} />} onClick={() => void go(0)}>
                                        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                                            <Text style={ellipsis}>{busy ? t('resolving') : t('query')}</Text>
                                            {error && (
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
