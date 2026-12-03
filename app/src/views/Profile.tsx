import type { ReactNode } from 'react'
import { startTransition, Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
    Avatar,
    ButtonBase,
    CCWallpaper,
    IconButton,
    Select,
    Text,
    View,
    Button,
    Tabs,
    Tab,
    Divider,
    useTheme,
    ListItem,
    Tooltip,
    OverlaySurface,
    Skeleton
} from '@concrnt/ui'
import { CfmRenderer } from '../components/CfmRenderer'
import { Confirm } from '../components/Confirm'
import { Header } from '../ui/Header'
import type { ScrollViewHandle } from '../types/ScrollView'
import { useClient } from '../contexts/Client'

import { MdMoreHoriz, MdSearch, MdClose } from 'react-icons/md'
import Tilt from 'react-parallax-tilt'
import { ProfileQRCard } from '../components/ProfileQRCard'
import { MdEdit } from 'react-icons/md'
import { ProfileEditor } from '../components/ProfileEditor'
import { ProfileLinks } from '../components/ProfileLinks'
import { Drawer } from '../ui/Drawer'
import { useNavigation } from '../contexts/Navigation'
import { QueryTimeline } from '../components/QueryTimeline'
import { MediaGridTimeline } from '../components/MediaGridTimeline'
import { usePersistent } from '../hooks/usePersistent'
import { usePreference } from '../contexts/Preference'
import type { Document } from '@concrnt/client'
import { NotFoundError, PermissionError } from '@concrnt/client'
import { ErrorBoundary } from 'react-error-boundary'
import { RenderError } from '../components/message/RenderError'
import { useDomainStatus } from '../hooks/useDomainStatus'
import type { ProfileLinksSchema, ProfileSchema } from '@concrnt/worldlib'
import { Schemas, semantics, User, profilePath } from '@concrnt/worldlib'
import { CssVar } from '../types/Theme'
import { AcknowledgeButton } from '../components/AcknowledgeButton'
import { AcknowledgeListView } from './AcknowledgeList'
import { useStack } from '../layouts/Stack'
import { shareText } from '../lib/share'
import { openUrl } from '@tauri-apps/plugin-opener'
import { SearchView } from './Search'
import { useSubscribe } from '../hooks/useSubscribe'
import { ProfileName } from '../components/ProfileName'
import { PrivateContentDoor } from '../components/PrivateContentDoor'
import { MdLock, MdDns, MdGridView, MdViewAgenda } from 'react-icons/md'
import { useMediaViewer } from '../contexts/MediaViewer'
import { useMediaProxy } from '../contexts/MediaProxy'
import { TimelineSkeleton } from '../components/TimelineSkeleton'

interface Props {
    ccid: string
    profileName?: string
    // 未知の外部ユーザーを解決するためのFQDN(explorer等、所在が分かっている経路から渡す)
    hint?: string
}

// useSubscribeはsuspendするので単独コンポーネントに分離し、利用側で<Suspense fallback={null}>に包む
const FollowedBadge = (props: { ccid: string }) => {
    const { t } = useTranslation('', { keyPrefix: 'views.profile' })
    const { client } = useClient()
    const [acknowledgers] = useSubscribe(client.acknowledgers)
    const followed = acknowledgers.some((a) => a.author === props.ccid)
    if (!followed) return null
    return (
        <Text
            variant="caption"
            style={{
                fontSize: '0.65rem',
                opacity: 0.6,
                fontWeight: 'normal',
                flexShrink: 0,
                border: `1px solid ${CssVar.divider}`,
                borderRadius: CssVar.round(0.5),
                padding: `1px ${CssVar.space(1)}`,
                whiteSpace: 'nowrap'
            }}
        >
            {t('followsYou')}
        </Text>
    )
}

// useSubscribeはsuspend/throwするので単独コンポーネントに分離し、利用側でSuspense+ErrorBoundaryに包む
// (ユーザーのドメインがオフラインでもプロフィール全体を落とさない)
const FollowCount = (props: { user: User; field: 'acknowledging' | 'acknowledged' }) => {
    const { t } = useTranslation('', { keyPrefix: 'views.profile' })
    const [stats] = useSubscribe(props.user.stats)
    return <Text>{t(props.field === 'acknowledging' ? 'following' : 'followers', { n: stats[props.field] })}</Text>
}

export const ProfileView = (props: Props) => {
    const { client } = useClient()
    const theme = useTheme()
    const navigation = useNavigation()

    const [reload, setReload] = useState(0)

    // 存在しないユーザーはnull、オフライン等の失敗はそのままthrowしてErrorBoundaryに届ける
    // (RenderErrorが失敗したホストの復帰を購読してresetし、onResetでpromiseを作り直す)
    const userPromise = useMemo(() => {
        return User.load(client, props.ccid, props.hint).catch((err): User | null => {
            if (err instanceof NotFoundError) return null
            throw err
        })
        // oxlint-disable-next-line react-hooks/exhaustive-deps
    }, [client, props.ccid, props.hint, reload])

    const profileKey = semantics.profile(props.ccid, props.profileName ?? 'main')

    // 表示はキャッシュ即出し(profilePromise)のまま、裏で最新を取得して置き換える(SWR)。
    // no-cacheの結果はKVSにも書き戻されるので次回表示の即出しキャッシュも最新化される
    const [freshProfile, setFreshProfile] = useState<Document<ProfileSchema> | null>(null)
    const [prevProfileKey, setPrevProfileKey] = useState(profileKey)
    if (prevProfileKey !== profileKey) {
        setPrevProfileKey(profileKey)
        setFreshProfile(null)
    }

    useEffect(() => {
        client.api
            .getDocument<ProfileSchema>(profileKey, props.hint, { cache: 'no-cache' })
            .then((doc) => setFreshProfile(doc))
            .catch(() => {
                // 権限エラー/404等はキャッシュ由来の表示(restricted/Anonymous)を維持する
            })
    }, [client, profileKey, props.hint, reload])

    const [links, setLinks] = useState<ProfileLinksSchema['links']>([])
    useEffect(() => {
        client.api
            .getDocument<ProfileLinksSchema>(semantics.links(props.ccid, props.profileName ?? 'main'), props.hint, {
                cache: 'no-cache'
            })
            .then((doc) => setLinks(doc.value.links))
            .catch(() => setLinks([]))
    }, [client, props.ccid, props.profileName, props.hint, reload])

    const profilePromise = useMemo<Promise<Document<ProfileSchema> | 'restricted'>>(() => {
        return client.api
            .getDocument<ProfileSchema>(semantics.profile(props.ccid, props.profileName ?? 'main'), props.hint)
            .catch((err): Document<ProfileSchema> | 'restricted' => {
                if (err instanceof PermissionError) {
                    return 'restricted'
                }
                const tmp: Document<ProfileSchema> = {
                    kind: 'record',
                    key: semantics.profile(props.ccid, props.profileName ?? 'main'),
                    schema: Schemas.profile,
                    author: props.ccid,
                    createdAt: new Date(),
                    value: {
                        username: 'Anonymous',
                        description: '',
                        avatar: '',
                        banner: ''
                    }
                }
                return tmp
            })
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- reload はプロフィールを取り直すためのトリガー
    }, [client, props.ccid, props.profileName, props.hint, reload])

    return (
        <View>
            <ErrorBoundary FallbackComponent={RenderError} onReset={() => setReload((prev) => prev + 1)}>
                <Suspense
                    fallback={
                        // Bodyのヘッダーと同じ寸法で組み、読み込み完了時のレイアウトシフトを抑える。戻るボタンは読み込み中も押せるよう実物を置く
                        <>
                            <div style={{ position: 'relative' }}>
                                <CCWallpaper
                                    style={{
                                        paddingTop:
                                            theme.variant === 'classic' ? 'env(safe-area-inset-top)' : undefined,
                                        height: '150px'
                                    }}
                                >
                                    <div style={{ padding: CssVar.space(1) }}>
                                        <div
                                            style={{
                                                color:
                                                    theme.variant === 'classic' ? CssVar.backdropText : CssVar.uiText,
                                                height: '40px',
                                                width: '40px'
                                            }}
                                        >
                                            {navigation.backNode}
                                        </div>
                                    </div>
                                </CCWallpaper>
                                {/* Skeletonは半透明なので、壁紙に重なる上半分が透けないよう下地を敷く */}
                                <div
                                    style={{
                                        position: 'absolute',
                                        transform: 'translateY(-50%)',
                                        left: CssVar.space(2),
                                        borderRadius: '4px',
                                        backgroundColor: CssVar.contentBackground
                                    }}
                                >
                                    <Skeleton width="100px" height="100px" style={{ borderRadius: '4px' }} />
                                </div>
                            </div>
                            <div
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: CssVar.space(2),
                                    padding: `0 ${CssVar.space(2)}`
                                }}
                            >
                                <div style={{ height: '50px' }} />
                                <Skeleton width="10rem" height="1.2rem" style={{ borderRadius: CssVar.round(1) }} />
                                <Skeleton width="18rem" height="12px" style={{ borderRadius: CssVar.round(1) }} />
                                <Skeleton width="8rem" height="12px" style={{ borderRadius: CssVar.round(1) }} />
                                <Skeleton width="80%" height="14px" style={{ borderRadius: CssVar.round(1) }} />
                                <Skeleton width="10rem" height="14px" style={{ borderRadius: CssVar.round(1) }} />
                            </div>
                            <TimelineSkeleton />
                        </>
                    }
                >
                    <Inner
                        ccid={props.ccid}
                        userPromise={userPromise}
                        profilePromise={profilePromise}
                        freshProfile={freshProfile}
                        links={links}
                        profileName={props.profileName ?? 'main'}
                        reload={() => {
                            setReload((prev) => prev + 1)
                        }}
                    />
                </Suspense>
            </ErrorBoundary>
        </View>
    )
}

interface InnerProps {
    ccid: string
    userPromise: Promise<User | null>
    profilePromise: Promise<Document<ProfileSchema> | 'restricted'>
    freshProfile: Document<ProfileSchema> | null
    links: ProfileLinksSchema['links']
    profileName: string
    reload: () => void
}

const Inner = (props: InnerProps) => {
    const { t } = useTranslation('', { keyPrefix: 'views.profile' })
    const user = use(props.userPromise)
    // use()は条件付き呼び出しが許可されている。fresh値が届いたらキャッシュ側は読まない
    const profile = props.freshProfile ?? use(props.profilePromise)

    if (user === null) {
        return <Text>{t('userNotFound')}</Text>
    }

    if (profile === 'restricted') {
        return <RestrictedBody ccid={props.ccid} user={user} profileName={props.profileName} />
    }

    return (
        <Body
            ccid={props.ccid}
            user={user}
            profile={profile}
            links={props.links}
            profileName={props.profileName}
            reload={props.reload}
        />
    )
}

interface BodyProps {
    ccid: string
    user: User
    profile: Document<ProfileSchema>
    links: ProfileLinksSchema['links']
    profileName: string
    reload: () => void
}

const Body = (props: BodyProps) => {
    const { getImageURL } = useMediaProxy()
    const { t } = useTranslation('', { keyPrefix: 'views.profile' })
    const profile = props.profile

    const { client } = useClient()
    const theme = useTheme()
    // フォロー数はユーザーのドメインから、フォローされているバッジは自ドメインから取る
    const userStatus = useDomainStatus(props.user.domain)
    const homeStatus = useDomainStatus()

    const navigation = useNavigation()
    const mediaViewer = useMediaViewer()
    const stack = useStack()

    const isMe = client.ccid === props.ccid

    const [blocks] = useSubscribe(client.blocks)
    const isBlocking = blocks.includes(props.ccid)
    const [mutedUsers, setMutedUsers] = usePreference('mutedUsers')
    const isMuting = mutedUsers.includes(props.ccid)

    const [tab, setTab] = useState<'posts' | 'media' | 'activity'>('posts')

    const scrollRef = useRef<ScrollViewHandle>(null)
    const frameRef = useRef<HTMLDivElement>(null)
    const [showHeader, setShowHeader] = useState(false)
    // タブ切替でタイムラインごと作り直され名前の要素も入れ替わるので、effectではなくcallback refで張り直す
    const nameRef = useCallback((el: HTMLDivElement | null) => {
        if (!el) return
        // 画面が低いと名前が最初から下にはみ出して見えないことがあるので、上へ抜けたときだけ出す
        const observer = new IntersectionObserver(([entry]) =>
            setShowHeader(
                !entry.isIntersecting &&
                    entry.boundingClientRect.top < (frameRef.current?.getBoundingClientRect().top ?? 0)
            )
        )
        observer.observe(el)
        return () => observer.disconnect()
    }, [])
    // Mediaタブの表示形式。端末ごとに記憶する
    const [mediaView, setMediaView] = usePersistent<'list' | 'grid'>('profile-media-view', 'grid')

    const [menuOpen, setMenuOpen] = useState(false)
    const [qrOpen, setQrOpen] = useState(false)
    const [blockConfirmOpen, setBlockConfirmOpen] = useState(false)
    const [unblockConfirmOpen, setUnblockConfirmOpen] = useState(false)
    const [profileEditorOpen, setProfileEditorOpen] = useState(false)

    const linksPageURL =
        'https://concrnt.world' +
        profilePath(props.ccid, props.profileName, props.user.alias) +
        '/links?hint=' +
        encodeURIComponent(props.user.domain)

    const target = useMemo(() => {
        switch (tab ?? '') {
            case 'posts':
                return {
                    prefix: semantics.homeTimeline(props.ccid, props.profileName ?? 'main') + '/',
                    query: {}
                }
            case 'media':
                return {
                    prefix: semantics.homeTimeline(props.ccid, props.profileName ?? 'main') + '/',
                    query: {
                        schema: Schemas.mediaMessage
                    }
                }
            case 'activity':
                return {
                    prefix: semantics.activityTimeline(props.ccid, props.profileName ?? 'main') + '/',
                    query: {}
                }
        }
    }, [props.ccid, props.profileName, tab])

    // シェア/QR用URLはデプロイ先ホストに関わらずconcrnt.world固定(OGP対応がconcrnt.worldのみのため)。
    // QRには解決用の ?hint=<ドメイン> を付ける(読み取り側がユーザーの所在ドメインを知らなくても開けるように)
    const shareURL = 'https://concrnt.world' + profilePath(props.ccid, props.profileName, props.user.alias)
    const qrURL = shareURL + '?hint=' + encodeURIComponent(props.user.domain)

    const selectOptions = useMemo(() => {
        const options: ReactNode[] = []
        options.push(
            <ListItem
                key="share"
                onClick={() => {
                    shareText(shareURL, profile.value.username ?? props.ccid).catch(() => {})
                    setMenuOpen(false)
                }}
            >
                <Text>{t('share')}</Text>
            </ListItem>
        )
        options.push(
            <ListItem
                key="qr"
                onClick={() => {
                    // 先にメニューを閉じる: webデスクトップのSelectはtop layerのpopoverなので、開いたままだとQRの上に残る
                    setMenuOpen(false)
                    setQrOpen(true)
                }}
            >
                <Text>{t('showQrCode')}</Text>
            </ListItem>
        )
        if (!isMe) {
            options.push(
                <ListItem
                    key="links"
                    onClick={() => {
                        void openUrl(linksPageURL)
                        setMenuOpen(false)
                    }}
                >
                    <Text>{t('links')}</Text>
                </ListItem>
            )
            options.push(
                <ListItem
                    key="mute"
                    onClick={() => {
                        setMutedUsers(
                            isMuting ? mutedUsers.filter((e) => e !== props.ccid) : [...mutedUsers, props.ccid]
                        )
                        setMenuOpen(false)
                    }}
                >
                    <Text>{isMuting ? t('unmute') : t('mute')}</Text>
                </ListItem>
            )
            if (isBlocking) {
                options.push(
                    <ListItem
                        key="unblock"
                        onClick={() => {
                            setUnblockConfirmOpen(true)
                        }}
                    >
                        <Text>{t('unblock')}</Text>
                    </ListItem>
                )
            } else {
                options.push(
                    <ListItem
                        key="block"
                        onClick={() => {
                            setBlockConfirmOpen(true)
                        }}
                    >
                        <Text>{t('block')}</Text>
                    </ListItem>
                )
            }
        }
        return options
    }, [
        isBlocking,
        isMuting,
        mutedUsers,
        setMutedUsers,
        isMe,
        t,
        shareURL,
        profile.value.username,
        props.ccid,
        linksPageURL
    ])

    // グリッド/リスト両方のタイムラインで同じヘッダーを使うため持ち上げる
    const header = (
        <>
            <div
                style={{
                    position: 'relative'
                }}
            >
                <CCWallpaper
                    src={getImageURL(profile.value.banner)}
                    style={{
                        paddingTop: theme.variant === 'classic' ? 'env(safe-area-inset-top)' : undefined,
                        height: '150px'
                    }}
                >
                    <div
                        style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: CssVar.space(1),
                            gap: CssVar.space(1)
                        }}
                    >
                        <div
                            style={{
                                color: theme.variant === 'classic' ? CssVar.backdropText : CssVar.uiText,
                                height: '40px',
                                width: '40px'
                            }}
                        >
                            {navigation.backNode}
                        </div>
                        <div style={{ flex: 1 }} />
                        {/* 投稿検索は crawler(mainnet)の explorer に、このプロフィールのホームタイムラインを in: フィルターにして委ねる */}
                        {client.server.layer === 'concrnt-mainnet' && (
                            <IconButton
                                variant="contained"
                                title={t('searchPosts')}
                                onClick={() => {
                                    stack.push(
                                        <SearchView
                                            initialQuery={
                                                'in:' + semantics.homeTimeline(props.ccid, props.profileName ?? 'main')
                                            }
                                        />
                                    )
                                }}
                            >
                                <MdSearch size={24} />
                            </IconButton>
                        )}
                        {selectOptions.length > 0 && (
                            <IconButton
                                variant="contained"
                                onClick={() => {
                                    setMenuOpen(true)
                                }}
                            >
                                <MdMoreHoriz size={24} />
                            </IconButton>
                        )}
                    </div>
                </CCWallpaper>
                <div
                    style={{
                        position: 'absolute',
                        transform: 'translateY(-50%)',
                        left: CssVar.space(2),
                        width: '100px',
                        height: '100px'
                    }}
                >
                    <Avatar
                        ccid={props.ccid}
                        style={{
                            width: `100px`,
                            height: `100px`,
                            cursor: profile.value.avatar ? 'pointer' : undefined
                        }}
                        src={profile.value.avatar}
                        onClick={() => {
                            const avatar = profile.value.avatar
                            if (!avatar) return
                            mediaViewer.open([{ mediaURL: avatar, mediaType: 'image/*' }])
                        }}
                    />
                    {props.profileName !== 'main' && (
                        // サブプロフィール表示中はメインプロフィールのアバターを右下に重ね、クリックでメインへ遷移する
                        <div style={{ position: 'absolute', right: '-6px', bottom: '-6px' }}>
                            <Tooltip content={<Text>{t('mainProfile')}</Text>}>
                                <ButtonBase
                                    aria-label={t('mainProfile')}
                                    style={{
                                        padding: 0,
                                        borderRadius: '6px',
                                        border: `2px solid ${CssVar.contentBackground}`,
                                        backgroundColor: CssVar.contentBackground,
                                        display: 'block'
                                    }}
                                    onClick={() => stack.push(<ProfileView ccid={props.ccid} />)}
                                >
                                    <Avatar
                                        ccid={props.ccid}
                                        src={props.user.profile.avatar}
                                        style={{ width: '32px', height: '32px' }}
                                    />
                                </ButtonBase>
                            </Tooltip>
                        </div>
                    )}
                </div>
            </div>
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: CssVar.space(2),
                    padding: `0 ${CssVar.space(2)}`
                }}
            >
                <div
                    style={{
                        minHeight: `50px`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-end'
                    }}
                >
                    {isMe ? (
                        <Button
                            variant="outlined"
                            startIcon={<MdEdit size={20} />}
                            onClick={() => setProfileEditorOpen(true)}
                        >
                            Edit Profile
                        </Button>
                    ) : (
                        <AcknowledgeButton
                            ccid={props.ccid}
                            watchTarget={semantics.homeTimeline(props.ccid, props.profileName ?? 'main')}
                            onChange={() => {
                                startTransition(() => {
                                    props.user.stats.reload()
                                })
                            }}
                        />
                    )}
                </div>
                <div>
                    <div ref={nameRef}>
                        <Text
                            variant="h6"
                            style={{
                                fontWeight: 'bold',
                                fontSize: '1.2rem',
                                textDecoration: isBlocking ? 'line-through' : undefined
                            }}
                        >
                            <ProfileName document={profile} />
                        </Text>
                    </div>
                    <Text
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: CssVar.space(1),
                            flexWrap: 'wrap'
                        }}
                    >
                        {props.user?.alias ? '@' + props.user.alias : null}
                        {client.ccid && !isMe && (
                            // 自ドメインのacknowledgersの取得失敗は装飾だけの問題なのでここで握りつぶし、復帰時に取り直す
                            <ErrorBoundary
                                fallback={null}
                                resetKeys={[homeStatus.onlineSince]}
                                onReset={() => client.acknowledgers.reload()}
                            >
                                <Suspense fallback={null}>
                                    <FollowedBadge ccid={props.ccid} />
                                </Suspense>
                            </ErrorBoundary>
                        )}
                    </Text>
                </div>
                <div>
                    <Text variant="caption">{props.ccid}</Text>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: CssVar.space(0.5) }}>
                    <MdDns size={14} style={{ opacity: 0.7 }} />
                    <Text variant="caption">{props.user.domain}</Text>
                </div>
                <div style={{ wordBreak: 'break-word' }}>
                    {profile.value.description ? (
                        <CfmRenderer messagebody={profile.value.description} emojiDict={{}} />
                    ) : (
                        <Text>{t('noDescription')}</Text>
                    )}
                </div>
                <ProfileLinks links={props.links} pageURL={isMe ? linksPageURL : undefined} />
                <div
                    style={{
                        display: 'flex',
                        gap: CssVar.space(2)
                    }}
                >
                    <div
                        style={{ cursor: 'pointer' }}
                        onClick={() =>
                            stack.push(
                                <AcknowledgeListView
                                    targetCcid={props.ccid}
                                    targetDomain={props.user.domain}
                                    initialTab="acknowledging"
                                    title={profile.value.username}
                                />
                            )
                        }
                    >
                        <ErrorBoundary
                            fallback={null}
                            resetKeys={[userStatus.onlineSince]}
                            onReset={() => props.user.stats.reload()}
                        >
                            <Suspense fallback={null}>
                                <FollowCount user={props.user} field="acknowledging" />
                            </Suspense>
                        </ErrorBoundary>
                    </div>
                    <div
                        style={{ cursor: 'pointer' }}
                        onClick={() =>
                            stack.push(
                                <AcknowledgeListView
                                    targetCcid={props.ccid}
                                    targetDomain={props.user.domain}
                                    initialTab="acknowledgers"
                                    title={profile.value.username}
                                />
                            )
                        }
                    >
                        <ErrorBoundary
                            fallback={null}
                            resetKeys={[userStatus.onlineSince]}
                            onReset={() => props.user.stats.reload()}
                        >
                            <Suspense fallback={null}>
                                <FollowCount user={props.user} field="acknowledged" />
                            </Suspense>
                        </ErrorBoundary>
                    </div>
                </div>
            </div>
            <Tabs>
                <Tab
                    selected={tab === 'posts'}
                    onClick={() => setTab('posts')}
                    groupId="profile-tabs"
                    style={{
                        color: CssVar.contentText
                    }}
                >
                    Posts
                </Tab>
                <Tab
                    selected={tab === 'media'}
                    onClick={() => setTab('media')}
                    groupId="profile-tabs"
                    style={{
                        color: CssVar.contentText
                    }}
                >
                    Media
                </Tab>
                <Tab
                    selected={tab === 'activity'}
                    onClick={() => setTab('activity')}
                    groupId="profile-tabs"
                    style={{
                        color: CssVar.contentText
                    }}
                >
                    Activity
                </Tab>
            </Tabs>
            {tab === 'media' && (
                <>
                    <div
                        style={{
                            display: 'flex',
                            justifyContent: 'flex-end',
                            gap: CssVar.space(1),
                            padding: `${CssVar.space(1)} ${CssVar.space(2)}`
                        }}
                    >
                        <IconButton
                            title={t('mediaViewList')}
                            onClick={() => setMediaView('list')}
                            style={{ opacity: mediaView === 'list' ? 1 : 0.5 }}
                        >
                            <MdViewAgenda size={20} />
                        </IconButton>
                        <IconButton
                            title={t('mediaViewGrid')}
                            onClick={() => setMediaView('grid')}
                            style={{ opacity: mediaView === 'grid' ? 1 : 0.5 }}
                        >
                            <MdGridView size={20} />
                        </IconButton>
                    </div>
                    <Divider />
                </>
            )}
        </>
    )

    return (
        <>
            <div
                ref={frameRef}
                style={{
                    position: 'relative',
                    flex: 1,
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden'
                }}
            >
                {tab === 'media' && mediaView === 'grid' ? (
                    <MediaGridTimeline ref={scrollRef} prefix={target.prefix} query={target.query} header={header} />
                ) : (
                    <QueryTimeline ref={scrollRef} prefix={target.prefix} query={target.query} header={header} />
                )}
                {/* 流し込むと出入りのたびにタイムラインがヘッダーの高さだけずれるので、上に重ねる。
                    zIndexは使わず、タイムラインの後ろに置くことで前面に出す(モーダル等のoverlayより前に出ないように) */}
                <div
                    data-testid="profile-sticky-header"
                    style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        transform: showHeader ? undefined : 'translateY(-100%)',
                        visibility: showHeader ? 'visible' : 'hidden',
                        transition: 'transform 0.2s, visibility 0.2s'
                    }}
                >
                    <Header
                        onTitleTap={() => scrollRef.current?.scrollToTop()}
                        right={
                            // Headerのrightは40px幅固定でボタン2つは収まらないので、右寄せにして左へはみ出させる
                            <div
                                style={{
                                    height: '100%',
                                    display: 'flex',
                                    justifyContent: 'flex-end',
                                    alignItems: 'center',
                                    gap: CssVar.space(1)
                                }}
                            >
                                {client.server.layer === 'concrnt-mainnet' && (
                                    <IconButton
                                        title={t('searchPosts')}
                                        style={{ color: 'inherit', flexShrink: 0 }}
                                        onClick={() => {
                                            stack.push(
                                                <SearchView
                                                    initialQuery={
                                                        'in:' +
                                                        semantics.homeTimeline(props.ccid, props.profileName ?? 'main')
                                                    }
                                                />
                                            )
                                        }}
                                    >
                                        <MdSearch size={24} />
                                    </IconButton>
                                )}
                                {selectOptions.length > 0 && (
                                    <IconButton
                                        style={{ color: 'inherit', flexShrink: 0 }}
                                        onClick={() => {
                                            setMenuOpen(true)
                                        }}
                                    >
                                        <MdMoreHoriz size={24} />
                                    </IconButton>
                                )}
                            </div>
                        }
                    >
                        <span>{profile.value.username ?? 'Anonymous'}</span>
                    </Header>
                </div>
            </div>
            <Select open={menuOpen} onClose={() => setMenuOpen(false)} options={selectOptions} />
            <OverlaySurface open={qrOpen} onClose={() => setQrOpen(false)}>
                {/* Modal(CenterDialog)は幅80vw・top30%固定で1:1.618のカードが収まらないため、全画面の独自レイアウト */}
                <div
                    data-testid="profile-qr-overlay"
                    style={{
                        position: 'fixed',
                        inset: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'rgba(0, 0, 0, 0.6)',
                        padding: 'max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom))',
                        boxSizing: 'border-box'
                    }}
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setQrOpen(false)
                    }}
                >
                    <div style={{ width: 'min(400px, 90vw, calc(80dvh / 1.618))' }}>
                        <Tilt glareEnable={true} glareBorderRadius="1%">
                            <ProfileQRCard
                                ccid={props.ccid}
                                username={profile.value.username ?? props.ccid}
                                avatar={profile.value.avatar}
                                alias={props.user.alias}
                                url={qrURL}
                            />
                        </Tilt>
                    </div>
                    <IconButton
                        title={t('closeQrCode')}
                        onClick={() => setQrOpen(false)}
                        style={{
                            position: 'absolute',
                            top: 'max(10px, env(safe-area-inset-top))',
                            right: '10px',
                            color: 'white'
                        }}
                    >
                        <MdClose size={24} />
                    </IconButton>
                </div>
            </OverlaySurface>
            <Confirm
                open={unblockConfirmOpen}
                onClose={() => setUnblockConfirmOpen(false)}
                title={t('unblockConfirmTitle')}
                onConfirm={() => {
                    void client?.unblock(props.ccid)
                }}
                description={t('unblockConfirmDescription')}
                confirmText={t('unblock')}
            />
            <Confirm
                open={blockConfirmOpen}
                onClose={() => setBlockConfirmOpen(false)}
                title={t('blockConfirmTitle')}
                onConfirm={() => {
                    void client?.block(props.ccid)
                }}
                description={t('blockConfirmDescription')}
                confirmText={t('block')}
            />
            <Drawer open={profileEditorOpen} onClose={() => setProfileEditorOpen(false)}>
                <ProfileEditor
                    targetURI={semantics.profile(props.ccid, props.profileName ?? 'main')}
                    onComplete={() => {
                        // TODO: useSubscribeパターンに移行する
                        props.reload()
                        void client.updateProfiles(true)
                        setProfileEditorOpen(false)
                    }}
                />
            </Drawer>
        </>
    )
}

interface RestrictedBodyProps {
    ccid: string
    user: User
    profileName: string
}

const RestrictedBody = (props: RestrictedBodyProps) => {
    const { t } = useTranslation('', { keyPrefix: 'views.profile' })
    const { client } = useClient()
    const homeStatus = useDomainStatus()
    const theme = useTheme()
    const navigation = useNavigation()
    const stack = useStack()

    const isMe = client.ccid === props.ccid

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column'
            }}
        >
            <div
                style={{
                    position: 'relative'
                }}
            >
                <CCWallpaper
                    style={{
                        paddingTop: theme.variant === 'classic' ? 'env(safe-area-inset-top)' : undefined,
                        height: '150px'
                    }}
                >
                    <div
                        style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: CssVar.space(1),
                            gap: CssVar.space(1)
                        }}
                    >
                        <div
                            style={{
                                color: theme.variant === 'classic' ? CssVar.backdropText : CssVar.uiText,
                                height: '40px',
                                width: '40px'
                            }}
                        >
                            {navigation.backNode}
                        </div>
                        <div style={{ flex: 1 }} />
                    </div>
                </CCWallpaper>
                <div
                    style={{
                        position: 'absolute',
                        transform: 'translateY(-50%)',
                        left: CssVar.space(2),
                        width: '100px',
                        height: '100px'
                    }}
                >
                    <Avatar
                        ccid={props.ccid}
                        style={{
                            width: `100px`,
                            height: `100px`
                        }}
                    />
                    {props.profileName !== 'main' && (
                        // サブプロフィール表示中はメインプロフィールのアバターを右下に重ね、クリックでメインへ遷移する
                        <div style={{ position: 'absolute', right: '-6px', bottom: '-6px' }}>
                            <Tooltip content={<Text>{t('mainProfile')}</Text>}>
                                <ButtonBase
                                    aria-label={t('mainProfile')}
                                    style={{
                                        padding: 0,
                                        borderRadius: '6px',
                                        border: `2px solid ${CssVar.contentBackground}`,
                                        backgroundColor: CssVar.contentBackground,
                                        display: 'block'
                                    }}
                                    onClick={() => stack.push(<ProfileView ccid={props.ccid} />)}
                                >
                                    <Avatar
                                        ccid={props.ccid}
                                        src={props.user.profile.avatar}
                                        style={{ width: '32px', height: '32px' }}
                                    />
                                </ButtonBase>
                            </Tooltip>
                        </div>
                    )}
                </div>
            </div>
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: CssVar.space(2),
                    padding: `0 ${CssVar.space(2)}`
                }}
            >
                <div
                    style={{
                        minHeight: `50px`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-end'
                    }}
                >
                    {!isMe && (
                        <AcknowledgeButton
                            ccid={props.ccid}
                            watchTarget={semantics.homeTimeline(props.ccid, props.profileName)}
                        />
                    )}
                </div>
                <div>
                    <Text
                        variant="h6"
                        style={{
                            fontWeight: 'bold',
                            fontSize: '1.2rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: CssVar.space(1)
                        }}
                    >
                        {props.user.alias ?? props.ccid}
                        <MdLock />
                        {client.ccid && !isMe && (
                            // 自ドメインのacknowledgersの取得失敗は装飾だけの問題なのでここで握りつぶし、復帰時に取り直す
                            <ErrorBoundary
                                fallback={null}
                                resetKeys={[homeStatus.onlineSince]}
                                onReset={() => client.acknowledgers.reload()}
                            >
                                <Suspense fallback={null}>
                                    <FollowedBadge ccid={props.ccid} />
                                </Suspense>
                            </ErrorBoundary>
                        )}
                    </Text>
                </div>
                <div>
                    <Text variant="caption">{props.ccid}</Text>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: CssVar.space(0.5) }}>
                    <MdDns size={14} style={{ opacity: 0.7 }} />
                    <Text variant="caption">{props.user.domain}</Text>
                </div>
            </div>
            <PrivateContentDoor
                kind="profile"
                targetUri={semantics.profile(props.ccid, props.profileName)}
                owner={props.ccid}
                notifyProfile={props.profileName}
            />
        </div>
    )
}
