import { type CSSProperties, Suspense, use, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
    Avatar,
    Button,
    CCImage,
    Confirm,
    IconButton,
    List as ListView,
    ListItem,
    Popover,
    useAnchor,
    Skeleton,
    Switch,
    Tab,
    Tabs,
    Text,
    TextField
} from '@concrnt/ui'
import { useNavigate } from 'react-router-dom'
import {
    MdClose,
    MdDelete,
    MdMoreHoriz,
    MdOutlineEmojiEmotions,
    MdOutlinePushPin,
    MdPlaylistRemove,
    MdPushPin
} from 'react-icons/md'
import { TimelinePicker } from './TimelinePicker'
import { TimelineTag } from './TimelineTag'
import { useClient } from '../contexts/Client'
import { useEmojiPicker } from '../contexts/EmojiPicker'
import type { List, ListSchema } from '@concrnt/worldlib'
import { type ListEntry, type ProfileSchema, Schemas, semantics, profilePath } from '@concrnt/worldlib'
import type { Document } from '@concrnt/client'
import { CssVar } from '../types/Theme'
import { useSubscribe } from '../hooks/useSubscribe'

interface Props {
    uri: string
    onComplete?: () => void
    onEntriesChanged?: () => void
}

export const ListSettings = (props: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'components.listSettings' })
    const { client } = useClient()

    const [pinnedLists] = useSubscribe(client.pinnedLists)
    const pin = pinnedLists.find((pin) => pin.uri === props.uri)

    const emojiPicker = useEmojiPicker()

    const [list, setList] = useState<List | null>(null)
    const [listName, setListName] = useState<string>('')
    const [iconURL, setIconURL] = useState<string>('')
    const [postTimelines, setPostTimelines] = useState<string[]>(pin?.defaultPostTimelines ?? [])
    const [postProfile, setPostProfile] = useState<string>(pin?.defaultProfile ?? client?.currentProfile ?? 'main')
    const [excludeSelf, setExcludeSelf] = useState<boolean>(pin?.excludeSelf ?? false)
    const [isIconTab, setIsIconTab] = useState<boolean>(pin?.isIconTab ?? false)

    const [menuOpen, setMenuOpen] = useState(false)
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
    const menuAnchor = useAnchor()
    const emojiPickerAnchor = useAnchor()

    const isPinned = pinnedLists.some((pin) => pin.uri === props.uri)

    useEffect(() => {
        if (!client) return

        void client.getList(props.uri).then((data) => {
            setList(data)
            setListName(data?.title ?? '')
            setIconURL(data?.iconURL ?? '')
        })
    }, [props.uri, client])

    const saveSettings = async () => {
        if (!client || !list) return

        const latest = await client.api.getDocument<ListSchema>(props.uri)
        const document: Document<ListSchema> = {
            kind: 'record',
            key: props.uri,
            schema: Schemas.list,
            value: {
                ...latest.value,
                name: listName,
                iconURL: iconURL || undefined
            },
            author: client.ccid,
            createdAt: new Date()
        }
        await client.api.commit(document)

        await client.updatePinnedList(props.uri, {
            defaultPostTimelines: postTimelines,
            defaultProfile: postProfile,
            excludeSelf,
            isIconTab
        })

        props.onComplete?.()
    }

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: CssVar.space(6),
                width: '100%',
                padding: CssVar.space(2)
            }}
        >
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    height: '40px'
                }}
            >
                <Text variant="h3">{t('title')}</Text>
                <div style={{ display: 'flex', alignItems: 'center', gap: CssVar.space(1) }}>
                    <IconButton onClick={() => setMenuOpen(true)} style={{ anchorName: menuAnchor }}>
                        <MdMoreHoriz size={20} />
                    </IconButton>
                    <Button
                        onClick={saveSettings}
                        busyChildren={t('saving')}
                        style={{ fontSize: '1rem', height: '32px' }}
                    >
                        {t('save')}
                    </Button>
                </div>
            </div>

            <Popover open={menuOpen} onClose={() => setMenuOpen(false)} anchor={menuAnchor}>
                <ListView dense disablePadding style={{ minWidth: '180px' }}>
                    <ListItem
                        icon={isPinned ? <MdOutlinePushPin size={20} /> : <MdPushPin size={20} />}
                        onClick={() => {
                            setMenuOpen(false)
                            if (isPinned) {
                                void client?.removePin(props.uri)
                            } else {
                                void client?.addPin(props.uri)
                            }
                        }}
                    >
                        {isPinned ? t('unpin') : t('pin')}
                    </ListItem>
                    <ListItem
                        icon={<MdDelete size={20} />}
                        onClick={() => {
                            setMenuOpen(false)
                            setDeleteConfirmOpen(true)
                        }}
                    >
                        {t('deleteList')}
                    </ListItem>
                </ListView>
            </Popover>
            <Confirm
                open={deleteConfirmOpen}
                onClose={() => setDeleteConfirmOpen(false)}
                title={t('confirmDeleteList')}
                onConfirm={() => {
                    void client?.deleteList(props.uri).then(() => {
                        props.onComplete?.()
                    })
                }}
                description={t('confirmDeleteListDescription')}
                confirmText={t('deleteList')}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: CssVar.space(2) }}>
                <Text variant="h5">{t('listName')}</Text>
                <div style={{ display: 'flex', alignItems: 'center', gap: CssVar.space(2) }}>
                    <IconButton
                        style={{ anchorName: emojiPickerAnchor, marginLeft: '-4px' }}
                        onClick={() => {
                            emojiPicker.open((emoji) => {
                                setIconURL(emoji.imageURL)
                                emojiPicker.close()
                            }, emojiPickerAnchor)
                        }}
                    >
                        {iconURL ? (
                            <CCImage src={iconURL} maxHeight={128} alt="" style={{ height: '24px' }} />
                        ) : (
                            <MdOutlineEmojiEmotions size={24} />
                        )}
                    </IconButton>
                    {iconURL && (
                        <IconButton onClick={() => setIconURL('')}>
                            <MdClose size={20} />
                        </IconButton>
                    )}
                    <div style={{ flexGrow: 1, minWidth: 0 }}>
                        <TextField value={listName} onChange={(e) => setListName(e.target.value)} />
                    </div>
                </div>
            </div>
            {isPinned && (
                <Suspense>
                    <DefaultPostTimelines
                        selected={postTimelines}
                        setSelected={setPostTimelines}
                        selectedProfile={postProfile}
                        setSelectedProfile={setPostProfile}
                    />
                </Suspense>
            )}
            {isPinned && (
                <div>
                    <div
                        style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            height: '40px'
                        }}
                    >
                        <Text>{t('includeSelf')}</Text>
                        <Switch checked={!excludeSelf} onChange={(include) => setExcludeSelf(!include)} />
                    </div>
                    {iconURL && (
                        <div
                            style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                height: '40px'
                            }}
                        >
                            <Text>{t('isIconTab')}</Text>
                            <Switch checked={isIconTab} onChange={setIsIconTab} />
                        </div>
                    )}
                </div>
            )}

            {list && (
                <Suspense>
                    <ContainedTimelines
                        list={list}
                        onComplete={props.onComplete}
                        onEntriesChanged={props.onEntriesChanged}
                    />
                </Suspense>
            )}
        </div>
    )
}

const ContainedTimelines = (props: { list: List; onComplete?: () => void; onEntriesChanged?: () => void }) => {
    const { t } = useTranslation('', { keyPrefix: 'components.listSettings' })
    const [entries] = useSubscribe(props.list.entries)
    const [tab, setTab] = useState<'community' | 'user'>('community')

    const activeColor = CssVar.contentLink
    const inactiveColor = `rgb(from ${CssVar.contentText} r g b / 0.7)`
    const tabStyle = (selected: boolean) => ({
        color: selected ? activeColor : inactiveColor,
        fontWeight: selected ? ('bold' as const) : ('normal' as const)
    })

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: CssVar.space(2) }}>
            <Text variant="h5">{t('containedTimelines')}</Text>
            <div>
                <Tabs>
                    <Tab
                        selected={tab === 'community'}
                        style={tabStyle(tab === 'community')}
                        onClick={() => setTab('community')}
                    >
                        <Text>{t('community')}</Text>
                    </Tab>
                    <Tab selected={tab === 'user'} style={tabStyle(tab === 'user')} onClick={() => setTab('user')}>
                        <Text>{t('user')}</Text>
                    </Tab>
                </Tabs>
                <ResolvedTimelineList
                    list={props.list}
                    entries={entries}
                    filter={tab}
                    onComplete={props.onComplete}
                    onEntriesChanged={props.onEntriesChanged}
                />
            </div>
        </div>
    )
}

const ResolvedTimelineList = (props: {
    list: List
    entries: ListEntry[]
    filter: 'community' | 'user'
    onComplete?: () => void
    onEntriesChanged?: () => void
}) => {
    const { t } = useTranslation('', { keyPrefix: 'components.listSettings' })
    const { client } = useClient()
    const navigate = useNavigate()

    const targetSchemas: string[] =
        props.filter === 'community' ? [Schemas.communityTimeline, Schemas.apInboxTimeline] : [Schemas.userTimeline]
    const filtered = props.entries.filter((entry) => entry.value?.href && targetSchemas.includes(entry.value?.schema))

    if (filtered.length === 0) {
        return (
            <Text variant="caption" style={{ lineHeight: '40px' }}>
                {t('noTimelines')}
            </Text>
        )
    }

    return (
        <>
            {filtered.map((entry) => (
                <div
                    key={entry.key}
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: CssVar.space(2),
                        height: '40px',
                        borderBottom: `1px solid ${CssVar.divider}`
                    }}
                >
                    <div style={{ display: 'flex', flex: 1, minWidth: 0 }}>
                        {props.filter === 'community' ? (
                            <TimelineTag
                                uri={entry.value.href}
                                style={{ cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis' }}
                                onClick={() => {
                                    props.onComplete?.()
                                    navigate('/timeline/' + encodeURIComponent(entry.value.href))
                                }}
                            />
                        ) : (
                            <UserTimelineItem
                                uri={entry.value.href}
                                style={{ cursor: 'pointer' }}
                                onClick={() => {
                                    props.onComplete?.()
                                    navigate(profilePath(entry.value.href.split('/')[2]))
                                }}
                            />
                        )}
                    </div>
                    <IconButton
                        style={{ marginRight: '-6px' }}
                        onClick={() => {
                            if (!client) return
                            void props.list.removeItem(client, entry.value.href).then(() => props.onEntriesChanged?.())
                        }}
                    >
                        <MdPlaylistRemove size={20} />
                    </IconButton>
                </div>
            ))}
        </>
    )
}

const UserTimelineItem = (props: { uri: string; onClick?: (e: React.MouseEvent) => void; style?: CSSProperties }) => {
    const { client } = useClient()

    // cckv://<ccid>/concrnt.world/profiles/<profile>/home-timeline
    const ccid = props.uri.split('/')[2]
    const profileName = props.uri.split('/')[5]

    const profilePromise = useMemo(() => {
        if (!client) return Promise.resolve<Partial<ProfileSchema>>({})
        return Promise.all([
            client.getUser(ccid),
            client.api.getDocument<ProfileSchema>(semantics.profile(ccid, profileName)).catch(() => null)
        ]).then(([user, doc]) => ({ ...user?.profile, ...doc?.value }))
    }, [client, ccid, profileName])

    return (
        <Suspense fallback={<Skeleton height={'1rem'} width={'3rem'} />}>
            <UserTimelineItemInner
                ccid={ccid}
                profilePromise={profilePromise}
                onClick={props.onClick}
                style={props.style}
            />
        </Suspense>
    )
}

const UserTimelineItemInner = (props: {
    ccid: string
    profilePromise: Promise<Partial<ProfileSchema>>
    onClick?: (e: React.MouseEvent) => void
    style?: CSSProperties
}) => {
    const profile = use(props.profilePromise)

    return (
        <span
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: CssVar.space(3)
            }}
            onClick={props.onClick}
        >
            <Avatar ccid={props.ccid} src={profile.avatar} style={{ width: 24, height: 24, flexShrink: 0 }} />
            <Text style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', ...props.style }}>
                {profile.username ?? 'anonymous'}
            </Text>
        </span>
    )
}

const DefaultPostTimelines = (props: {
    selected: string[]
    setSelected: (timelines: string[]) => void
    selectedProfile: string
    setSelectedProfile: (profile: string) => void
}) => {
    const { t } = useTranslation('', { keyPrefix: 'components.listSettings' })

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: CssVar.space(2) }}>
            <Text variant="h5">{t('defaultPostTimelines')}</Text>
            <TimelinePicker
                selected={props.selected}
                setSelected={props.setSelected}
                selectedProfile={props.selectedProfile}
                setSelectedProfile={props.setSelectedProfile}
            />
        </div>
    )
}
