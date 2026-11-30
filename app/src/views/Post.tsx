import { MessageContainer } from '../components/message'
import { CCImage, Avatar, Divider, Tabs, Tab, Text, View } from '@concrnt/ui'
import { FAB } from '../ui/FAB'
import { Header } from '../ui/Header'
import { MdReply, MdAddReaction } from 'react-icons/md'
import { Suspense, startTransition, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useClient } from '../contexts/Client'
import type {
    LikeAssociationSchema,
    Message,
    ProfileSchema,
    ReactionAssociationSchema,
    ReplyAssociationSchema,
    RerouteAssociationSchema
} from '@concrnt/worldlib'
import { Association, Schemas } from '@concrnt/worldlib'
import { useEmojiPicker } from '../contexts/EmojiPicker'
import { useHaptics } from '../contexts/Haptics'
import { CssVar } from '../types/Theme'
import { useStack } from '../layouts/Stack'
import { ProfileView } from './Profile'
import { MessageSkeleton } from '../components/message/MessageSkeleton'
import { RenderError } from '../components/message/RenderError'
import { ErrorBoundary } from 'react-error-boundary'
import { useComposer } from '../contexts/Composer'
import { TimeDiff } from '../components/TimeDiff'
import { QueryTimelineContext } from '../components/QueryTimeline'

export type PostTab = 'replies' | 'reroutes' | 'favorites' | 'reactions'

interface Props {
    uri: string
    initialTab?: PostTab
    initialReaction?: string
    // ビューアのドロワー等に埋め込むとき: 自前のヘッダー/FABを出さない
    embedded?: boolean
}

export const PostView = (props: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'views.post' })
    const { client } = useClient()
    const { push } = useStack()
    const { hapticLight } = useHaptics()
    const composer = useComposer()
    const emojiPicker = useEmojiPicker()
    const [tab, setTab] = useState<PostTab>(props.initialTab ?? 'replies')
    const [message, setMessage] = useState<Message<any> | null>(null)

    // --- Replies / Reroutes / Favorites ---
    const [replies, setReplies] = useState<Association<ReplyAssociationSchema>[]>([])
    const [reroutes, setReroutes] = useState<Association<RerouteAssociationSchema>[]>([])
    const [favorites, setFavorites] = useState<Association<LikeAssociationSchema>[]>([])
    const [loading, setLoading] = useState(false)

    // --- Reactions（絵文字ごと集約表示） ---
    const [reactionCounts, setReactionCounts] = useState<Record<string, number>>({})
    const [selectedReaction, setSelectedReaction] = useState<string | null>(null)
    const [reactionMembers, setReactionMembers] = useState<Association<ReactionAssociationSchema>[]>([])
    const [loadingMembers, setLoadingMembers] = useState(false)

    // PostViewはQueryTimelineの外なので、リアクション時のqt.update(メッセージキャッシュ破棄)が素通りして
    // useOptimisticのrevertで表示が巻き戻る。ここで破棄+再レンダーを肩代わりして、
    // transition内でMessageContainerが新鮮な値を取り直せるようにする
    const [messageRevision, bumpMessageRevision] = useReducer((x: number) => x + 1, 0)
    const refreshMessageCache = useCallback(
        (href: string) => {
            client?.invalidateMessage(href)
            // hrefはmessage.key側のことがあるが、MessageContainerはprops.uriをキーにキャッシュしている
            if (href !== props.uri) client?.invalidateMessage(props.uri)
            bumpMessageRevision()
        },
        [client, props.uri]
    )

    // メッセージのdistributes取得用
    const messagePromise = useMemo(() => {
        // oxlint-disable-next-line no-unused-expressions -- 参照しないと exhaustive-deps が依存を不要と判定する
        messageRevision // キャッシュ破棄後に取り直す
        return client?.getMessage<any>(props.uri)
    }, [client, props.uri, messageRevision])

    useEffect(() => {
        messagePromise?.then((msg) => setMessage(msg ?? null)).catch(() => setMessage(null))
    }, [messagePromise])

    // 特定リアクションのメンバー一覧を取得
    const fetchReactionMembers = useCallback(
        async (imageUrl: string) => {
            if (!client) return
            setSelectedReaction(imageUrl)
            setLoadingMembers(true)
            try {
                const sds = await client.api.getAssociationsAll(props.uri, {
                    schema: Schemas.reactionAssociation,
                    variant: imageUrl
                })
                const members = sds.map((sd) =>
                    Association.fromSignedDocument(sd)
                ) as Association<ReactionAssociationSchema>[]
                setReactionMembers(members)
            } catch (e) {
                console.error('Failed to fetch reaction members:', e)
            } finally {
                setLoadingMembers(false)
            }
        },
        [client, props.uri]
    )

    // 長押し遷移で指定されたリアクションを初回表示時に一度だけ展開する
    const pendingReaction = useRef<string | null>(props.initialReaction ?? null)

    const fetchAssociations = useCallback(
        async (targetTab: PostTab) => {
            if (!client) return
            setLoading(true)
            try {
                if (targetTab === 'reactions') {
                    // リアクションは種別ごとのカウントを取得
                    const counts = await client.api.getAssociationCounts(props.uri, Schemas.reactionAssociation)
                    setReactionCounts(counts)
                    const initial = pendingReaction.current
                    pendingReaction.current = null
                    if (initial && counts[initial]) {
                        void fetchReactionMembers(initial)
                    } else {
                        setSelectedReaction(null)
                        setReactionMembers([])
                    }
                } else {
                    const schemaMap: Record<string, string> = {
                        replies: Schemas.replyAssociation,
                        reroutes: Schemas.rerouteAssociation,
                        favorites: Schemas.likeAssociation
                    }
                    const sds = await client.api.getAssociationsAll(props.uri, {
                        schema: schemaMap[targetTab]
                    })
                    const associations = sds.map((sd) => Association.fromSignedDocument(sd))

                    switch (targetTab) {
                        case 'replies':
                            setReplies(associations)
                            break
                        case 'reroutes':
                            setReroutes(associations)
                            break
                        case 'favorites':
                            setFavorites(associations)
                            break
                    }
                }
            } catch (e) {
                console.error('Failed to fetch associations:', e)
            } finally {
                setLoading(false)
            }
        },
        [client, props.uri, fetchReactionMembers]
    )

    useEffect(() => {
        // oxlint-disable-next-line react/set-state-in-effect -- fetchAssociations の setState はすべて await の後で、effect 内で同期には走らない
        void fetchAssociations(tab)
    }, [tab, fetchAssociations])

    const handleReply = useCallback(async () => {
        const msg = await messagePromise
        if (!msg) return
        const communityDestinations =
            msg.distributes?.filter(
                (uri: string) =>
                    !uri.includes('/main/home-timeline') &&
                    !uri.includes('/main/activity-timeline') &&
                    !uri.includes('/main/notify-timeline')
            ) ?? []
        // 候補は省略してknownCommunities全体にする(投稿先は元メッセージの配信先に限らない)
        composer.open(communityDestinations, 'reply', msg)
    }, [messagePromise, composer])

    const queryTimeline = useMemo(() => ({ update: refreshMessageCache }), [refreshMessageCache])

    return (
        <>
            <View style={props.embedded ? { margin: 0, borderRadius: 0 } : undefined}>
                {!props.embedded && <Header>Message</Header>}
                <div
                    style={{
                        flex: 1,
                        overflowY: 'auto',
                        touchAction: 'pan-y'
                    }}
                >
                    <div
                        style={{
                            padding: CssVar.space(1)
                        }}
                    >
                        <QueryTimelineContext.Provider value={queryTimeline}>
                            <ErrorBoundary FallbackComponent={RenderError}>
                                <Suspense fallback={<MessageSkeleton />}>
                                    <MessageContainer uri={props.uri} forceExpanded detail />
                                </Suspense>
                            </ErrorBoundary>
                        </QueryTimelineContext.Provider>
                    </div>
                    <Divider />
                    <Tabs>
                        <Tab
                            selected={tab === 'replies'}
                            onClick={() => setTab('replies')}
                            groupId="post-detail-tabs"
                            style={{ color: CssVar.contentText, flex: 1 }}
                        >
                            Replies
                        </Tab>
                        <Tab
                            selected={tab === 'reroutes'}
                            onClick={() => setTab('reroutes')}
                            groupId="post-detail-tabs"
                            style={{ color: CssVar.contentText, flex: 1 }}
                        >
                            Reroutes
                        </Tab>
                        <Tab
                            selected={tab === 'favorites'}
                            onClick={() => setTab('favorites')}
                            groupId="post-detail-tabs"
                            style={{ color: CssVar.contentText, flex: 1 }}
                        >
                            Favorites
                        </Tab>
                        <Tab
                            selected={tab === 'reactions'}
                            onClick={() => setTab('reactions')}
                            groupId="post-detail-tabs"
                            style={{ color: CssVar.contentText, flex: 1 }}
                        >
                            Reactions
                        </Tab>
                    </Tabs>

                    <div
                        style={{
                            padding: CssVar.space(1),
                            display: 'flex',
                            flexDirection: 'column',
                            gap: CssVar.space(1)
                        }}
                    >
                        {loading && (
                            <div style={{ padding: CssVar.space(2), textAlign: 'center', opacity: 0.5 }}>
                                <Text>{t('loading')}</Text>
                            </div>
                        )}

                        {!loading && tab === 'replies' && (
                            <>
                                {replies.length === 0 && (
                                    <div style={{ padding: CssVar.space(2), textAlign: 'center', opacity: 0.5 }}>
                                        <Text>{t('noReplies')}</Text>
                                    </div>
                                )}
                                {replies.map((reply) => (
                                    <div
                                        key={reply.ccfs}
                                        style={{
                                            backgroundColor: CssVar.contentBackground,
                                            borderRadius: CssVar.round(1),
                                            padding: CssVar.space(1)
                                        }}
                                    >
                                        <QueryTimelineContext.Provider value={queryTimeline}>
                                            <ErrorBoundary FallbackComponent={RenderError}>
                                                <Suspense fallback={<MessageSkeleton />}>
                                                    <MessageContainer uri={reply.value.targetURI} />
                                                </Suspense>
                                            </ErrorBoundary>
                                        </QueryTimelineContext.Provider>
                                    </div>
                                ))}
                            </>
                        )}

                        {!loading && tab === 'reroutes' && (
                            <>
                                {reroutes.length === 0 && (
                                    <div style={{ padding: CssVar.space(2), textAlign: 'center', opacity: 0.5 }}>
                                        <Text>{t('noReroutes')}</Text>
                                    </div>
                                )}
                                {reroutes.map((reroute) => (
                                    <AssociationUserItem
                                        key={reroute.ccfs}
                                        association={reroute}
                                        onClick={() =>
                                            push(
                                                <ProfileView
                                                    ccid={reroute.author}
                                                    profileName={reroute.authorProfileName ?? undefined}
                                                />
                                            )
                                        }
                                    >
                                        {t('rerouted')}
                                    </AssociationUserItem>
                                ))}
                            </>
                        )}

                        {!loading && tab === 'favorites' && (
                            <>
                                {favorites.length === 0 && (
                                    <div style={{ padding: CssVar.space(2), textAlign: 'center', opacity: 0.5 }}>
                                        <Text>{t('noFavorites')}</Text>
                                    </div>
                                )}
                                {favorites.map((fav) => (
                                    <AssociationUserItem
                                        key={fav.ccfs}
                                        association={fav}
                                        onClick={() =>
                                            push(
                                                <ProfileView
                                                    ccid={fav.author}
                                                    profileName={fav.authorProfileName ?? undefined}
                                                />
                                            )
                                        }
                                    >
                                        {t('favorited')}
                                    </AssociationUserItem>
                                ))}
                            </>
                        )}

                        {!loading && tab === 'reactions' && (
                            <>
                                {/* リアクション追加ボタン */}
                                <div
                                    onClick={() => {
                                        if (!client || !message) return
                                        emojiPicker.open((emoji) => {
                                            hapticLight()
                                            startTransition(async () => {
                                                await message
                                                    .reaction(client, emoji.shortcode, emoji.imageURL)
                                                    .catch((err) => console.error('Failed to add reaction:', err))
                                                void fetchAssociations('reactions')
                                            })
                                            emojiPicker.close()
                                        })
                                    }}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: CssVar.space(2),
                                        padding: CssVar.space(2),
                                        border: `1px solid ${CssVar.divider}`,
                                        borderRadius: CssVar.round(2),
                                        cursor: 'pointer',
                                        color: CssVar.contentText,
                                        opacity: 0.6
                                    }}
                                >
                                    <MdAddReaction size={18} />
                                    <span style={{ fontSize: '0.95rem' }}>{t('addReaction')}</span>
                                </div>
                                {Object.keys(reactionCounts).length === 0 && (
                                    <div style={{ padding: CssVar.space(2), textAlign: 'center', opacity: 0.5 }}>
                                        <Text>{t('noReactions')}</Text>
                                    </div>
                                )}

                                {/* リアクション絵文字チップ一覧 */}
                                {Object.keys(reactionCounts).length > 0 && (
                                    <div
                                        style={{
                                            display: 'flex',
                                            flexWrap: 'wrap',
                                            gap: '8px'
                                        }}
                                    >
                                        {Object.entries(reactionCounts).map(([imageUrl, count]) => (
                                            <button
                                                key={imageUrl}
                                                onClick={() => fetchReactionMembers(imageUrl)}
                                                style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '4px',
                                                    padding: '4px 10px',
                                                    borderRadius: '16px',
                                                    border:
                                                        selectedReaction === imageUrl
                                                            ? `2px solid ${CssVar.contentLink}`
                                                            : `1px solid ${CssVar.divider}`,
                                                    backgroundColor:
                                                        selectedReaction === imageUrl
                                                            ? CssVar.backdropBackground
                                                            : 'transparent',
                                                    cursor: 'pointer',
                                                    color: CssVar.contentText,
                                                    fontSize: '14px'
                                                }}
                                            >
                                                <CCImage
                                                    src={imageUrl}
                                                    maxHeight={128}
                                                    alt=""
                                                    style={{ height: '20px' }}
                                                />
                                                <span>{count}</span>
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {/* 選択中リアクションのメンバー一覧 */}
                                {selectedReaction && (
                                    <>
                                        <Divider />
                                        {loadingMembers && (
                                            <div
                                                style={{
                                                    padding: CssVar.space(2),
                                                    textAlign: 'center',
                                                    opacity: 0.5
                                                }}
                                            >
                                                <Text>{t('loading')}</Text>
                                            </div>
                                        )}
                                        {!loadingMembers &&
                                            reactionMembers.map((member) => (
                                                <AssociationUserItem
                                                    key={member.ccfs}
                                                    association={member}
                                                    onClick={() =>
                                                        push(
                                                            <ProfileView
                                                                ccid={member.author}
                                                                profileName={member.authorProfileName ?? undefined}
                                                            />
                                                        )
                                                    }
                                                />
                                            ))}
                                    </>
                                )}
                            </>
                        )}
                    </div>
                </div>
            </View>
            {!props.embedded && (
                <FAB onClick={handleReply}>
                    <MdReply size={24} />
                </FAB>
            )}
        </>
    )
}

// --- アソシエーション著者表示コンポーネント ---

interface AssociationUserItemProps {
    association: Association<any>
    children?: React.ReactNode
    onClick?: () => void
}

const AssociationUserItem = (props: AssociationUserItemProps) => {
    const { client } = useClient()
    // サブプロフィール(profileURI)やprofileOverrideの解決はAssociation側に任せる
    const [profile, setProfile] = useState<ProfileSchema | null>(null)

    useEffect(() => {
        if (!client) return
        void props.association.loadAuthorProfile(client).then((p) => setProfile(p))
    }, [props.association, client])

    return (
        <div
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: `${CssVar.space(1)} 0`,
                cursor: 'pointer'
            }}
            onClick={props.onClick}
        >
            <Avatar ccid={props.association.author} src={profile?.avatar} style={{ width: '32px', height: '32px' }} />
            {/* 時刻(TimeDiff)は縮めないので、名前側がminWidth:0で縮んでellipsisになる */}
            <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                <span
                    style={{ fontWeight: 'bold', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                    {profile?.username || 'Anonymous'}
                </span>
                {props.children && <span style={{ opacity: 0.7 }}>{props.children}</span>}
            </div>
            <TimeDiff
                date={
                    props.association.createdAt instanceof Date
                        ? props.association.createdAt
                        : new Date(props.association.createdAt)
                }
            />
        </div>
    )
}
