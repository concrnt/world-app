import { Chip } from '@concrnt/ui'

import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { MdCheckCircle, MdHistory, MdOutlineHome, MdOutlineTag } from 'react-icons/md'
import { SiActivitypub } from 'react-icons/si'
import { RiBlueskyLine } from 'react-icons/ri'
import { IoMdCloseCircle } from 'react-icons/io'
import { IoMdAdd } from 'react-icons/io'

import { useClient } from '../contexts/Client'
import { Avatar, ListItem, Popover, Skeleton, useAnchor } from '@concrnt/ui'
import { CssVar } from '../types/Theme'
import { useHaptics } from '../contexts/Haptics'
import { useKeyboard } from '../contexts/Keyboard'
import { Select } from './Select'
import { ProfileName } from './ProfileName'
import { useResource } from '../hooks/useResource'
import { useTimelineSearch } from '../contexts/TimelineSearch'
import type { SearchHit, SearchProvider } from '../lib/timelineSearch'
import { isApInboxKey } from '../utils/activitypub'
import { isBskyInboxKey } from '../utils/bluesky'

interface Props {
    selected: string[]
    setSelected: (selected: string[]) => void
    // 候補の検索プロバイダー。省略時は TimelineSearch context(knownCommunities + crawler の合成)
    provider?: SearchProvider
    postHome?: boolean
    setPostHome?: (postHome: boolean) => void
    selectedProfile?: string
    setSelectedProfile?: (profile: string) => void
    addLabel?: string
    single?: boolean
}

export const TimelinePicker = (props: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'components.timelinePicker' })
    const { client } = useClient()
    const { hapticSelection } = useHaptics()
    const profileAnchor = useAnchor()
    const dropdownAnchor = useAnchor()
    const keyboard = useKeyboard()

    const [profileSelectOpen, setProfileSelectOpen] = useState(false)

    const [focused, setFocused] = useState(false)
    const [focusedIdx, setFocusedIdx] = useState<number>(0)

    const [filter, setFilter] = useState('')

    const inputRef = useRef<HTMLInputElement>(null)

    const contextProvider = useTimelineSearch()
    const provider = props.provider ?? contextProvider

    // プロバイダーから届いた最新の候補。known の結果は search() 内で同期的に届くので打鍵と同じレンダーで追従し、
    // crawler の結果やスナップショットの到着は後から同じコールバックで差し替わる(サスペンドしない)
    const [hits, setHits] = useState<SearchHit[]>([])
    // 一度でも見たヒット。選択済みchipのラベル/解決hintに使う(blurで候補が消えてもラベルを保つ)
    const seenRef = useRef(new Map<string, SearchHit>())

    useEffect(() => {
        const controller = new AbortController()
        provider.search(filter, controller.signal, (next) => {
            for (const hit of next) seenRef.current.set(hit.uri, hit)
            setHits(next)
        })
        return () => controller.abort()
    }, [provider, filter])

    const options = useMemo(() => hits.filter((hit) => !props.selected.includes(hit.uri)), [hits, props.selected])

    // 投稿元プロフィール（未指定時はクライアントのcurrentProfileにフォールバック）
    const activeProfile = props.selectedProfile ?? client?.currentProfile ?? 'main'
    const activeProfileDoc = client?.profiles?.[activeProfile]
    const profileAvatar = activeProfileDoc?.value.avatar ?? client?.profile.avatar
    const profileUsername = activeProfileDoc?.value.username ?? client?.profile.username ?? 'Home'

    return (
        <div
            style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '8px',
                position: 'relative',
                alignItems: 'center',
                anchorName: dropdownAnchor
            }}
        >
            {/* 投稿元を持たない用途(招待のタイムライン選択など)では自分のチップを出さない */}
            {props.setSelectedProfile && (
                <Chip
                    onClick={() => {
                        hapticSelection()
                        if (!client) return
                        setProfileSelectOpen(true)
                    }}
                    headElement={
                        <Avatar
                            ccid={client?.ccid ?? ''}
                            src={profileAvatar}
                            style={{
                                width: 20,
                                height: 20
                            }}
                        />
                    }
                    tailElement={
                        <IoMdCloseCircle
                            size={16}
                            style={{
                                transform: props.postHome === false ? 'rotate(45deg)' : 'none',
                                transition: 'transform 0.2s'
                            }}
                            onClick={(e) => {
                                e.stopPropagation()
                                props.setPostHome?.(!props.postHome)
                            }}
                        />
                    }
                    style={{
                        textDecoration: props.postHome === false ? 'line-through' : 'none',
                        opacity: props.postHome === false ? 0.5 : 1,
                        anchorName: profileAnchor
                    }}
                >
                    {profileUsername}
                </Chip>
            )}
            {props.selected.map((sel) => {
                const seen = seenRef.current.get(sel)
                return (
                    <Chip
                        key={sel}
                        headElement={<DestinationIcon uri={sel} />}
                        tailElement={
                            <IoMdCloseCircle
                                size={16}
                                onClick={() => {
                                    props.setSelected(props.selected.filter((s) => s !== sel))
                                }}
                            />
                        }
                    >
                        <DestinationLabel uri={sel} name={seen?.name} />
                    </Chip>
                )
            })}
            {props.single && props.selected.length > 0 ? null : focused ? (
                <input
                    ref={inputRef}
                    autoFocus
                    type="text"
                    style={{
                        flex: '1',
                        border: 'none',
                        outline: 'none',
                        padding: '8px',
                        borderRadius: '4px',
                        background: 'transparent'
                    }}
                    value={filter}
                    onChange={(e) => {
                        setFilter(e.target.value)
                        setFocusedIdx(0)
                    }}
                    onFocus={() => setFocused(true)}
                    onBlur={() => {
                        setFocused(false)
                        setFilter('')
                        setFocusedIdx(0)
                    }}
                    onKeyDown={(e) => {
                        switch (e.key) {
                            case 'Escape':
                                inputRef.current?.blur()
                                break
                            case 'Enter':
                                if (options.length > 0 && focusedIdx >= 0 && focusedIdx < options.length) {
                                    provider.remember?.(options[focusedIdx])
                                    props.setSelected([...props.selected, options[focusedIdx].uri])
                                    inputRef.current?.blur()
                                }
                                break
                            case 'ArrowDown':
                                e.preventDefault()
                                setFocusedIdx((prev) => (prev + 1) % options.length)
                                break
                            case 'ArrowUp':
                                e.preventDefault()
                                setFocusedIdx((prev) => (prev - 1 + options.length) % options.length)
                                break
                        }
                    }}
                />
            ) : (
                <Chip
                    variant="outlined"
                    onClick={() => {
                        hapticSelection()
                        setFocused(true)
                    }}
                    tailElement={<IoMdAdd size={16} />}
                >
                    {props.addLabel ?? t('addDestination')}
                </Chip>
            )}
            {/* モーダル(Composer等)のoverflowにクリップされないよう、候補一覧はtop layerに出す。
                開閉はinputのfocus/blurが真実の源泉なのでlight dismissのないmanualにする(onCloseは発火しない) */}
            <Popover
                open={focused && options.length > 0}
                onClose={() => {}}
                mode="manual"
                anchor={dropdownAnchor}
                style={{
                    width: 'anchor-size(width)',
                    padding: 0,
                    borderRadius: '4px',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)',
                    // 候補が多くても投稿欄からはみ出さないように内部スクロールにする
                    maxHeight: 'min(40vh, 300px)',
                    overflowY: 'auto',
                    overscrollBehavior: 'contain',
                    // ネイティブpopoverはソフトキーボードを知らないので、表示中に下へ開くと
                    // キーボードの裏に入る。入力欄の上側に開き、上に収まらなければflip-blockで下へ戻る
                    ...(keyboard.visible ? { top: 'auto', bottom: `calc(anchor(top) + ${CssVar.space(1)})` } : {})
                }}
            >
                {options.map((opt) => (
                    <div
                        key={opt.uri}
                        ref={(el) => {
                            // 内部スクロール化に伴い、キーボード選択中の候補が見切れないよう追従させる
                            if (focusedIdx === options.indexOf(opt)) el?.scrollIntoView({ block: 'nearest' })
                        }}
                        style={{
                            padding: '8px',
                            cursor: 'pointer',
                            borderBottom: `1px solid ${CssVar.divider}`,
                            backgroundColor: focusedIdx === options.indexOf(opt) ? CssVar.divider : 'transparent'
                        }}
                        onMouseDown={() => {
                            // 手動で選んだ候補だけを履歴に残す(プロバイダー側が履歴を持たなければ何もしない)
                            provider.remember?.(opt)
                            props.setSelected([...props.selected, opt.uri])
                            // 選ぶと入力欄ごと消えるので、blurを発火させずにfocused状態が残らないよう先に外す
                            if (props.single) inputRef.current?.blur()
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span
                                style={{
                                    flex: 1,
                                    minWidth: 0,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap'
                                }}
                            >
                                {opt.name}
                            </span>
                            {/* 最近手動で選んだ候補は履歴アイコンで、どうして先頭に居るのかを示す */}
                            {opt.recent && <MdHistory size={14} style={{ opacity: 0.7, flexShrink: 0 }} />}
                            {/* リスト登録済みの候補は、ack済みユーザーと同じチェックマークで区別する */}
                            {opt.known && (
                                <MdCheckCircle
                                    size={14}
                                    style={{ opacity: 0.7, flexShrink: 0 }}
                                    title={t('inYourLists')}
                                />
                            )}
                        </div>
                    </div>
                ))}
            </Popover>
            <Select
                open={profileSelectOpen}
                onClose={() => setProfileSelectOpen(false)}
                title={t('postProfile')}
                options={Object.entries(client?.profiles ?? {}).map(([key, profile]) => (
                    <ListItem
                        key={key}
                        icon={
                            <Avatar
                                ccid={profile.author}
                                src={profile.value.avatar}
                                style={{ width: '32px', height: '32px' }}
                            />
                        }
                        onClick={() => {
                            props.setSelectedProfile?.(key)
                            setProfileSelectOpen(false)
                        }}
                    >
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                paddingLeft: CssVar.space(2)
                            }}
                        >
                            <ProfileName document={profile} />
                        </div>
                    </ListItem>
                ))}
                anchor={profileAnchor}
            />
        </div>
    )
}

// ホームタイムライン(cckv://<ccid>[@hint]/concrnt.world/profiles/<profile>/home-timeline)は名前を持たないので、持ち主の名前で見せる
const HOME_TIMELINE = /^cckv:\/\/([^/@]+)(?:@[^/]+)?\/concrnt\.world\/profiles\/([^/]+)\/home-timeline$/

const DestinationIcon = (props: { uri: string }) => {
    if (isApInboxKey(props.uri)) return <SiActivitypub size={16} />
    if (isBskyInboxKey(props.uri)) return <RiBlueskyLine size={16} />
    if (HOME_TIMELINE.test(props.uri)) return <MdOutlineHome size={16} />
    return <MdOutlineTag size={16} />
}

// 投稿先chipのラベル。生の cckv:// を出すとchipが横に伸びて削除ボタンが押せなくなるので、
// 種類の分かるURI(ホーム/ブリッジのinbox)はその旨を、名前の引けないものは「不明」を出す
const DestinationLabel = (props: { uri: string; name?: string }) => {
    const { t } = useTranslation('', { keyPrefix: 'components.timelinePicker' })
    const name = props.name?.trim()
    if (name && !name.startsWith('cckv://')) return <ChipLabel>{name}</ChipLabel>
    if (isApInboxKey(props.uri)) return <ChipLabel>ActivityPub</ChipLabel>
    if (isBskyInboxKey(props.uri)) return <ChipLabel>Bluesky</ChipLabel>
    const home = HOME_TIMELINE.exec(props.uri)
    if (home) {
        return (
            <Suspense fallback={<ChipLabel>{t('home')}</ChipLabel>}>
                <HomeOwnerName ccid={home[1]} profile={home[2]} />
            </Suspense>
        )
    }
    // リスト未登録のタイムラインを直接開いた時など、候補に無い投稿先も名前を解決してchipで見せる
    return (
        <Suspense fallback={<Skeleton height="1em" width="3rem" />}>
            <ResolvedTimelineName uri={props.uri} />
        </Suspense>
    )
}

// Chip の中央 div は minWidth:0 を持たないので、省略記号はこの span 側で効かせる
const ChipLabel = (props: { children: React.ReactNode }) => (
    <span
        style={{
            display: 'block',
            maxWidth: '12em',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap'
        }}
    >
        {props.children}
    </span>
)

const HomeOwnerName = (props: { ccid: string; profile: string }) => {
    const { t } = useTranslation('', { keyPrefix: 'components.timelinePicker' })
    const { client } = useClient()
    const user = useResource(`picker-user:${props.ccid}`, () => client.getUser(props.ccid).catch(() => null))
    const username = user?.profile.username?.trim()
    return (
        <ChipLabel>{username ? username + (props.profile !== 'main' ? '/' + props.profile : '') : t('home')}</ChipLabel>
    )
}

// 失敗を null に畳む(名前が引けなければ「不明」)
const ResolvedTimelineName = (props: { uri: string }) => {
    const { t } = useTranslation('', { keyPrefix: 'components.timelinePicker' })
    const { client } = useClient()
    const timeline = useResource(`picker-timeline:${props.uri}`, () => client.getTimeline(props.uri).catch(() => null))
    return <ChipLabel>{timeline?.name?.trim() || timeline?.shortname?.trim() || t('unknown')}</ChipLabel>
}
