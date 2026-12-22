import { type ReactNode, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { motion } from 'motion/react'
import { MdSearch, MdTag, MdTravelExplore } from 'react-icons/md'
import { Avatar, Divider, List, ListItem, OverlaySurface, Text, TextField } from '@concrnt/ui'

import { IsCCID } from '@concrnt/client'
import { CssVar } from '../types/Theme'
import { type CommunityHit, type UserHit, fetchSearch } from '../components/SearchExplorer'
import { useClient } from './Client'
import { QueryResolveError, resolveQueryTarget } from '../lib/query'
import { postPath, profilePath } from '@concrnt/worldlib'

// v1(concrnt-world)のCommandPaletteのweb移植。Ctrl/Cmd+Kでクイックスイッチャーを開き、
// 先頭の「照会」行(入力をcckv:// / CCID / 共有URLとして解決)と
// crawlerのコミュニティ/ユーザー検索結果を矢印キー+Enterで選んで遷移する

const CommandPaletteContext = createContext<{ open: (fromMenu?: boolean) => void }>({ open: () => {} })

export const useCommandPalette = () => useContext(CommandPaletteContext)

interface Props {
    children: ReactNode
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
    const listRef = useRef<HTMLDivElement>(null)

    const reset = (): void => {
        setOpen(false)
        setQuery('')
        setResults(undefined)
        setSelectedIndex(0)
        setError(null)
    }

    const value = useMemo(
        () => ({
            open: (fromMenu = false) => {
                setFromMenu(fromMenu)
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
                setOpen(true)
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [])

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
                        navigate(profilePath(target.ccid, target.profileName, undefined, target.hint))
                        break
                    case 'post':
                        navigate(postPath(target.uri, undefined, target.hint))
                        break
                    case 'timeline':
                        navigate('/timeline/' + encodeURIComponent(target.uri))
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
        } else if (index - offset < communities.length) {
            navigate('/timeline/' + encodeURIComponent(communities[index - offset].cckv))
        } else {
            const user = users[index - offset - communities.length]
            if (!user) return
            navigate(
                profilePath(user.ccid) +
                    // 自ドメインが未知のユーザーでも解決できるよう、所在サーバーをhintとして運ぶ
                    (user.sourceServer ? '?hint=' + encodeURIComponent(user.sourceServer) : '')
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
                                {t('tipShortcut')}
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
