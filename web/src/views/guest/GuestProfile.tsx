import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Text, Button, Tabs, Tab, Divider, IconButton } from '@concrnt/ui'
import { CfmRenderer } from '../../components/CfmRenderer'
import { View } from '../../components/View'
import { Header } from '../../components/Header'
import type { ScrollViewHandle } from '../../types/ScrollView'
import { useClient } from '../../contexts/Client'
import { useLocation, useNavigate } from 'react-router-dom'

import { QueryTimeline } from '../../components/QueryTimeline'
import { MediaGridTimeline } from '../../components/MediaGridTimeline'
import { usePersistent } from '../../hooks/usePersistent'
import type { Document } from '@concrnt/client'
import { NotFoundError, renderUriTemplate } from '@concrnt/client'
import type { ProfileLinksSchema, ProfileSchema, User } from '@concrnt/worldlib'
import { Schemas, semantics, profilePath } from '@concrnt/worldlib'
import { ProfileLinks } from '../../components/ProfileLinks'
import { ProfileHeader } from '../../components/ProfileHeader'
import { CssVar } from '../../types/Theme'
import { useSubscribe } from '../../hooks/useSubscribe'
import { ProfileName } from '../../components/ProfileName'
import { MdLock, MdGridView, MdViewAgenda } from 'react-icons/md'
import { useMediaProxy } from '../../contexts/MediaProxy'

interface Props {
    ccid: string
    profileName?: string
    // 未知の外部ユーザーを解決するためのFQDN(explorer等、所在が分かっている経路から渡す)
    hint?: string
}

// views/Profile.tsx のゲスト(未ログイン)版。書き込みを伴うUI(編集・フォロー・ブロック等)を持たない
export const GuestProfileView = (props: Props) => {
    const { client } = useClient()

    const userPromise = useMemo(() => {
        return client.getUser(props.ccid, props.hint).catch(() => null)
    }, [client, props.ccid, props.hint])

    const profilePromise = useMemo<Promise<Document<ProfileSchema> | null>>(() => {
        return client.api
            .getDocument<ProfileSchema>(semantics.profile(props.ccid, props.profileName ?? 'main'), props.hint)
            .catch((err): Document<ProfileSchema> | null => {
                if (err instanceof NotFoundError) return null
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
    }, [client, props.ccid, props.profileName, props.hint])

    return (
        <View>
            <Suspense>
                <Inner
                    ccid={props.ccid}
                    userPromise={userPromise}
                    profilePromise={profilePromise}
                    profileName={props.profileName ?? 'main'}
                />
            </Suspense>
        </View>
    )
}

interface InnerProps {
    ccid: string
    userPromise: Promise<User | null>
    profilePromise: Promise<Document<ProfileSchema> | null>
    profileName: string
}

const Inner = (props: InnerProps) => {
    const { t } = useTranslation('', { keyPrefix: 'web.guestProfile' })
    const user = use(props.userPromise)
    const profile = use(props.profilePromise)

    if (user === null || profile === null) {
        return (
            <>
                <meta name="robots" content="noindex" />
                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: CssVar.space(1),
                        padding: CssVar.space(4)
                    }}
                >
                    <Text style={{ fontSize: '4rem', fontWeight: 'bold' }}>404</Text>
                    <Text variant="h3">{t(user === null ? 'userNotFound' : 'profileNotFound')}</Text>
                </div>
            </>
        )
    }
    return <Body ccid={props.ccid} user={user} profile={profile} profileName={props.profileName} />
}

interface BodyProps {
    ccid: string
    user: User
    profile: Document<ProfileSchema>
    profileName: string
}

const Body = (props: BodyProps) => {
    const { client } = useClient()
    const { getImageURL } = useMediaProxy()
    const { t } = useTranslation('', { keyPrefix: 'web.guestProfile' })
    const [stats] = useSubscribe(props.user.stats)
    const profile = props.profile
    // 鍵垢はプロフィール文書自体は読めて、そのポリシーの閲覧者リストに自分が居なければ投稿が見えない
    const readersPolicy = profile.policy?.entries?.find(
        (e) => e.url === 'https://policy.concrnt.world/t/restrict-readers.json'
    )
    const restricted =
        !!readersPolicy && props.ccid !== client.ccid && !(readersPolicy.params?.entities ?? []).includes(client.ccid)

    const [links, setLinks] = useState<ProfileLinksSchema['links']>([])
    useEffect(() => {
        client.api
            .getDocument<ProfileLinksSchema>(semantics.links(props.ccid, props.profileName), props.user.domain)
            .then((doc) => setLinks(doc.value.links))
            .catch(() => setLinks([]))
    }, [client, props.ccid, props.profileName, props.user.domain])

    // --- クローラー向け: title/description/canonical と ProfilePage JSON-LD ---
    // どのドメインで配信されても同じプロフィールなので、canonicalと構造化データのURLはconcrnt.worldに統一する
    const profileURL = 'https://concrnt.world' + profilePath(props.ccid, props.profileName)
    // ccfs://はクローラーが取得できないのでresolveエンドポイント(303でファイルへ)に変換する
    const resolveURL = (src?: string): string | undefined => {
        if (!src) return undefined
        if (!src.startsWith('ccfs://')) return src
        if (client.server && 'net.concrnt.core.resolve' in client.server.endpoints) {
            return `https://${client.api.defaultHost}${renderUriTemplate(client.server, 'net.concrnt.core.resolve', { uri: src })}`
        }
        return `https://${client.api.defaultHost}/api/v2/resolve?uri=${encodeURIComponent(src)}`
    }
    const username = profile.value.username ?? 'Anonymous'
    let description = (profile.value.description ?? '').replace(/!\[[^\]]*\]\(([^)]*)\)/g, '').trim()
    if (description.length > 300) description = description.slice(0, 300) + '…'
    const jsonLd = {
        '@context': 'https://schema.org',
        '@type': 'ProfilePage',
        dateCreated: new Date(profile.createdAt).toISOString(),
        mainEntity: {
            '@type': 'Person',
            identifier: props.ccid,
            name: username,
            alternateName: props.user.alias,
            description: profile.value.description,
            image: resolveURL(profile.value.avatar),
            url: profileURL,
            interactionStatistic: [
                {
                    '@type': 'InteractionCounter',
                    interactionType: 'https://schema.org/FollowAction',
                    userInteractionCount: stats.acknowledged
                }
            ],
            agentInteractionStatistic: [
                {
                    '@type': 'InteractionCounter',
                    interactionType: 'https://schema.org/FollowAction',
                    userInteractionCount: stats.acknowledging
                }
            ]
        }
    }

    const navigate = useNavigate()

    const location = useLocation()
    const hash = location.hash.slice(1)
    const tab = hash === 'media' || hash === 'activity' ? hash : 'posts'
    const setTab = (tab: 'posts' | 'media' | 'activity') =>
        navigate({ search: location.search, hash: tab }, { replace: true })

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

    // グリッド/リスト両方のタイムラインで同じヘッダーを使うため持ち上げる
    const header = (
        <>
            <ProfileHeader
                ccid={props.ccid}
                avatar={profile.value.avatar}
                banner={getImageURL(profile.value.banner)}
                main={
                    props.profileName !== 'main'
                        ? {
                              avatar: props.user.profile.avatar,
                              onClick: () => void navigate(profilePath(props.ccid, undefined, props.user.alias))
                          }
                        : undefined
                }
                button={
                    <Button variant="outlined" onClick={() => navigate('/login')}>
                        {t('loginToFollow')}
                    </Button>
                }
                nameRef={nameRef}
                name={<ProfileName document={profile} />}
                sub={props.user.alias ? '@' + props.user.alias : null}
            >
                <div
                    style={{
                        display: 'flex',
                        gap: CssVar.space(2)
                    }}
                >
                    <Text>{t('following', { n: stats.acknowledging })}</Text>
                    <Text>{t('followers', { n: stats.acknowledged })}</Text>
                </div>
                <div style={{ wordBreak: 'break-word' }}>
                    {profile.value.description ? (
                        <CfmRenderer messagebody={profile.value.description} emojiDict={{}} />
                    ) : (
                        <Text>{t('noDescription')}</Text>
                    )}
                </div>
                <ProfileLinks
                    links={links}
                    pageURL={
                        window.location.origin +
                        profilePath(props.ccid, props.profileName, props.user.alias, props.user.domain) +
                        '/links'
                    }
                    isMe={false}
                />
            </ProfileHeader>
            {!restricted && (
                <>
                    <Tabs>
                        <Tab
                            selected={tab === 'posts'}
                            onClick={() => setTab('posts')}
                            style={{
                                color: CssVar.contentText
                            }}
                        >
                            Posts
                        </Tab>
                        <Tab
                            selected={tab === 'media'}
                            onClick={() => setTab('media')}
                            style={{
                                color: CssVar.contentText
                            }}
                        >
                            Media
                        </Tab>
                        <Tab
                            selected={tab === 'activity'}
                            onClick={() => setTab('activity')}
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
            )}
        </>
    )

    return (
        <>
            <title>{`${username} on Concrnt`}</title>
            {restricted ? (
                <meta name="robots" content="noindex" />
            ) : (
                <>
                    {description !== '' && <meta name="description" content={description} />}
                    <link rel="canonical" href={profileURL} />
                    <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
                </>
            )}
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
                {restricted ? (
                    <div style={{ flex: 1, overflowY: 'auto' }}>
                        {header}
                        <div
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: CssVar.space(2),
                                padding: CssVar.space(4)
                            }}
                        >
                            <MdLock size={48} style={{ opacity: 0.5 }} />
                            <Text>{t('privateProfile')}</Text>
                            <Text variant="caption">{t('loginRequired')}</Text>
                            <Button onClick={() => navigate('/login')}>{t('login')}</Button>
                        </div>
                    </div>
                ) : tab === 'media' && mediaView === 'grid' ? (
                    <MediaGridTimeline ref={scrollRef} prefix={target.prefix} query={target.query} header={header} />
                ) : (
                    <QueryTimeline ref={scrollRef} prefix={target.prefix} query={target.query} header={header} />
                )}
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
                    <Header onTitleTap={() => scrollRef.current?.scrollToTop()}>
                        <span>{username}</span>
                    </Header>
                </div>
            </div>
        </>
    )
}
