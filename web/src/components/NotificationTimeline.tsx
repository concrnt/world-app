import {
    Fragment,
    startTransition,
    Suspense,
    useCallback,
    useEffect,
    useImperativeHandle,
    useReducer,
    useRef,
    useState,
    use,
    useMemo
} from 'react'
import { useTranslation } from 'react-i18next'
import type { ScrollViewProps } from '../types/ScrollView'
import { useClient } from '../contexts/Client'
import { usePreference } from '../contexts/Preference'
import { useDomainStatus } from '../hooks/useDomainStatus'
import type { QueryTimelineReader } from '@concrnt/client'
import type {
    Client,
    Message,
    ReactionAssociationSchema,
    LikeAssociationSchema,
    FollowAckSchema,
    AtprotoFollowNotifySchema,
    ReadAccessRequestAssociationSchema,
    MediaMessageSchema
} from '@concrnt/worldlib'
import { Schemas, postPath, profilePath } from '@concrnt/worldlib'
import { MessageContainer, MessageSnapshotContext } from './message'
import type { NotificationSnapshot } from '../lib/timelineSnapshot'
import { QueryTimelineContext } from './QueryTimeline'
import { CCImage, Avatar, Button, CssVar, Divider, Skeleton, Text } from '@concrnt/ui'
import { CfmRenderer } from './CfmRenderer'
import type { BskyProfile } from '../utils/bluesky'
import { resolveBskyActor } from '../utils/bluesky'
import { MessageSkeleton } from './message/MessageSkeleton'
import { Loading } from './message/Loading'
import { RenderError } from './message/RenderError'
import { ErrorBoundary } from 'react-error-boundary'
import { Blurhash } from 'react-blurhash'
import { MdStar, MdEmojiEmotions, MdPersonAdd, MdLock } from 'react-icons/md'
import { PullToRefresh } from './PullToRefresh'
import { useNavigate } from 'react-router-dom'
import { VisibilityAuto } from './VisibilityAuto'

// 通知を集約した表示単位
// - summarised-like: 同じ投稿に対する Like をまとめたもの
// - summarised-reaction: 同じ投稿に対する Reaction をまとめたもの（絵文字違いでもここでひとまとめ）
// - follow: フォロー通知（集約せず 1 件ずつ）
// - bsky-follow: Blueskyユーザーからのフォロー通知（集約せず 1 件ずつ）
// - readaccess: 閲覧リクエスト通知（集約せず 1 件ずつ、承認/無視ボタン付き）
// - normal: Reply / Reroute / Mention など、集約しない単発通知
export interface WrappedNotification {
    key: string
    type: 'summarised-like' | 'summarised-reaction' | 'follow' | 'bsky-follow' | 'readaccess' | 'normal'
    items: Message<any>[]
    // normal の元 ChunklineItem 情報（MessageContainer に渡すため）
    href?: string
    source?: string
}

interface Props extends ScrollViewProps {
    prefix: string
    query?: any
    batchSize?: number
    header?: React.ReactNode
    // 起動時に前回表示していた通知の行を先に描くためのスナップショット(マウント時に1回だけ取り込む)。
    // 対象(prefix/query)が一致するときだけ使い、本物の先頭ページが届くまで
    // pull-to-refresh中の見た目(先頭スピナー)で表示する
    initialTimeline?: NotificationSnapshot
    // 表示中の行が変わったときに呼ばれる(スナップショットの保存用)
    onHeadChange?: (prefix: string, query: any, rows: WrappedNotification[]) => void
    // ユーザーが手動でpull-to-refreshを作動させたときに呼ばれる(自動の再取得では呼ばない)。
    // 通知画面の未読クリアなど「見た」扱いにしたい処理用
    onPullToRefresh?: () => void
}

// 集約キーのサフィックス（'$' を含むキーは集約対象として識別する）
const KEY_SUFFIX_LIKE = '$like'
const KEY_SUFFIX_REACTION = '$reaction'
// フォローは集約しないが、normal と区別するため専用サフィックスで識別する
const KEY_SUFFIX_FOLLOW = '$follow'
// Blueskyからのフォローも集約しない
const KEY_SUFFIX_BSKYFOLLOW = '$bskyfollow'
// 閲覧リクエストも集約しない
const KEY_SUFFIX_READACCESS = '$readaccess'

// 左アイコンコラムの共通スタイル
// - 幅 56px は既存 MessageLayout のアバタースペース(48px+gap8px)と揃えるため
// - paddingLeft 5px は画面端とアイコンの間の余白
const ICON_COLUMN_WIDTH = '56px'
const ICON_COLUMN_PADDING_LEFT = '5px'
const ICON_SIZE = 32

// 画面が埋まっていないときの追い読み判定の猶予(ms)。初期値から判定ごとに倍増し上限で頭打ち
const FILL_DELAY_MIN = 100
const FILL_DELAY_MAX = 1000

export const NotificationTimeline = (props: Props) => {
    // 取得対象(フィルタ等)が変わったら中身ごと作り直す(呼び出し側がquery参照を作り直しても、内容が同じなら維持)
    return (
        <NotificationTimelineInner
            key={props.prefix + '|' + JSON.stringify(props.query ?? {}) + '|' + (props.batchSize ?? '')}
            {...props}
        />
    )
}

const NotificationTimelineInner = (props: Props) => {
    const { client } = useClient()
    // 通知タイムラインは自分のリソースなので取得先は自ドメイン
    const homeStatus = useDomainStatus()
    // このインスタンスの取得対象は固定(変わったら外側でkeyごと作り直される)
    const [target] = useState(() => ({
        prefix: props.prefix,
        query: props.query ?? {},
        batchSize: props.batchSize ?? 16
    }))

    // 起動時スナップショット。本物の先頭ページに差し替えたらundefinedになる(以後は使わない)。
    // 表示中はpull-to-refresh実行中の見た目にし、末尾のLoading・End表示は出さない
    const [snapshot, setSnapshot] = useState(() =>
        props.initialTimeline &&
        props.initialTimeline.prefix === target.prefix &&
        JSON.stringify(props.initialTimeline.query) === JSON.stringify(target.query)
            ? props.initialTimeline
            : undefined
    )
    const snapshotRef = useRef(snapshot)
    // スナップショット表示のまま先頭取得に失敗した(オフライン)。自ドメイン復帰時に取り直す
    const initFailedRef = useRef(false)
    const saveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const onHeadChangeRef = useRef(props.onHeadChange)
    useEffect(() => {
        onHeadChangeRef.current = props.onHeadChange
    }, [props.onHeadChange])

    const loadingRef = useRef(true)
    const fillDelayRef = useRef(FILL_DELAY_MIN)
    const scrollPositionRef = useRef<number>(0)
    // 表示は集約済みのnotificationsで行うので、readerの更新(onUpdate)は購読しない
    const readerRef = useRef<QueryTimelineReader | undefined>(undefined)
    // readerをどのClientで初期化したか。Activityのhidden→visible復帰やStrictModeでは
    // refを残したままeffectだけが再実行されるので、同じClientなら何もしない
    const initializedRef = useRef<Client | undefined>(undefined)
    const [loading, setLoading] = useState(snapshot === undefined)
    const [hasMoreData, setHasMoreData] = useState<boolean>(snapshot !== undefined)
    const [notifications, setNotifications] = useState<WrappedNotification[]>(snapshot?.rows ?? [])
    // PullToRefresh のインジケータ表示制御用（reload 中は spinner アイコンになる）
    const [isFetching, setIsFetching] = useState(snapshot !== undefined)

    // 表示中の行をデバウンスして保存させる(フィルタ無しのときだけonHeadChangeが渡される)。
    // スナップショット表示中は本物がまだ無いので保存しない
    useEffect(() => {
        if (!onHeadChangeRef.current || snapshot || notifications.length === 0) return
        clearTimeout(saveTimerRef.current)
        saveTimerRef.current = setTimeout(() => {
            onHeadChangeRef.current?.(target.prefix, target.query, notifications)
        }, 1000)
        return () => clearTimeout(saveTimerRef.current)
    }, [notifications, snapshot, target])

    // スナップショット表示から本物の先頭ページへ差し替える。集約済みの行はMessageを解決済みで持つので、
    // transition内で切り替えればnormal行のネスト先(リプライ元)が未解決でも解決まで旧表示が保持される
    const swapToLive = useCallback((hasMore: boolean, newNotifications: WrappedNotification[]) => {
        snapshotRef.current = undefined
        startTransition(() => {
            setSnapshot(undefined)
            setIsFetching(false)
            setHasMoreData(hasMore)
            setNotifications(newNotifications)
        })
    }, [])

    // reader.body のうちどこまで集約済みかを保持するカーソル
    // init/reload で 0 リセット、readMore で積み上げる
    const iter = useRef(0)

    // 変えても購読(readerのeffect)を作り直さないようrefで読む
    const [mutedUsers] = usePreference('mutedUsers')
    const mutedUsersRef = useRef(mutedUsers)
    useEffect(() => {
        mutedUsersRef.current = mutedUsers
    }, [mutedUsers])

    const summariseNotifications = useCallback(async (): Promise<WrappedNotification[]> => {
        if (!readerRef.current) return []

        const newItems = readerRef.current.body.slice(iter.current, readerRef.current.body.length)
        iter.current = readerRef.current.body.length

        // ChunklineItem 自体は { href, source, timestamp } のみ（href / source は optional）。
        // Message を resolve しつつ、normal のとき MessageContainer に渡せるよう元情報を保持する。
        const resolved = await Promise.all(
            newItems.map(async (item) => {
                if (!item.href) return { item, msg: null }
                const hint = item.source ? new URL(item.source).hostname : undefined
                const msg = await client.getMessage<any>(item.href, hint).catch(() => null)
                return { item, msg }
            })
        )

        // 集約用 Map。key のサフィックスで summarised / normal を判別する
        const summarized = new Map<string, { items: Message<any>[]; href: string; source?: string }>()

        for (const { item, msg } of resolved) {
            if (!msg) continue
            if (mutedUsersRef.current.includes(msg.author)) continue
            if (!item.href) continue // href がないと集約キーや MessageContainer に渡せないのでスキップ

            let key: string
            switch (msg.schema) {
                case Schemas.likeAssociation:
                    key = (msg.associationTarget?.uri ?? msg.uri) + KEY_SUFFIX_LIKE
                    break
                case Schemas.reactionAssociation:
                    key = (msg.associationTarget?.uri ?? msg.uri) + KEY_SUFFIX_REACTION
                    break
                case Schemas.followAck:
                    // フォローは集約しない（対象投稿がなく時系列がぼやけるため）。
                    // href はこの association 自身の uri なので 1 件ごとに一意なキーになる。
                    key = item.href + KEY_SUFFIX_FOLLOW
                    break
                case Schemas.atprotoFollowNotify:
                    // Blueskyからのフォロー通知。集約しない
                    key = item.href + KEY_SUFFIX_BSKYFOLLOW
                    break
                case Schemas.readAccessRequestAssociation:
                    // 閲覧リクエストも集約しない
                    key = item.href + KEY_SUFFIX_READACCESS
                    break
                default:
                    // reply / reroute / mention など → 集約しない
                    key = item.href
            }

            const existing = summarized.get(key)
            if (existing) {
                existing.items.push(msg)
            } else {
                summarized.set(key, { items: [msg], href: item.href, source: item.source })
            }
        }

        const result: WrappedNotification[] = []
        for (const [key, value] of summarized) {
            if (value.items.length === 0) continue

            if (key.endsWith(KEY_SUFFIX_LIKE)) {
                result.push({
                    key: value.items[0].uri,
                    type: 'summarised-like',
                    items: value.items
                })
            } else if (key.endsWith(KEY_SUFFIX_REACTION)) {
                result.push({
                    key: value.items[0].uri,
                    type: 'summarised-reaction',
                    items: value.items
                })
            } else if (key.endsWith(KEY_SUFFIX_BSKYFOLLOW)) {
                result.push({
                    key: value.items[0].uri,
                    type: 'bsky-follow',
                    items: value.items
                })
            } else if (key.endsWith(KEY_SUFFIX_FOLLOW)) {
                result.push({
                    key: value.items[0].uri,
                    type: 'follow',
                    items: value.items
                })
            } else if (key.endsWith(KEY_SUFFIX_READACCESS)) {
                result.push({
                    key: value.items[0].uri,
                    type: 'readaccess',
                    items: value.items
                })
            } else {
                result.push({
                    key,
                    type: 'normal',
                    items: value.items,
                    href: value.href,
                    source: value.source
                })
            }
        }

        return result
    }, [client])

    useEffect(() => {
        if (initializedRef.current === client) return
        // Client差し替えでは、取り直しが届くまで表示中の行を残す(届いたら丸ごと置き換える)
        const t = client.newQueryTimelineReader()
        readerRef.current = t
        initializedRef.current = client
        loadingRef.current = true

        t.init(target.prefix, target.query, target.batchSize)
            .then(async (hasMore) => {
                if (readerRef.current !== t) return
                iter.current = 0
                const newNotifications = await summariseNotifications()
                if (readerRef.current !== t) return
                if (snapshotRef.current) {
                    swapToLive(hasMore, newNotifications)
                    return
                }
                setHasMoreData(hasMore)
                setNotifications(newNotifications)
            })
            .catch((e) => {
                if (readerRef.current !== t) return
                console.error('Failed to initialize notification timeline:', e)
                // スナップショット表示中なら(オフラインでも)そのまま残し、自ドメイン復帰時に取り直す
                if (snapshotRef.current) {
                    initFailedRef.current = true
                    setIsFetching(false)
                }
            })
            .finally(() => {
                if (readerRef.current !== t) return
                loadingRef.current = false
                setLoading(false)
            })
    }, [client, target, summariseNotifications, swapToLive])

    const scrollRef = useRef<HTMLDivElement>(null)

    useImperativeHandle(props.ref, () => ({
        scrollToTop: () => {
            if (scrollRef.current) {
                scrollRef.current.scrollTo({ top: 0, behavior: 'smooth' })
            }
        }
    }))

    // PullToRefresh のリロード処理
    // reader.reload() で body を更新した後、iter を 0 に戻して再集約する
    const onRefresh = useCallback(async () => {
        if (!readerRef.current) return
        setIsFetching(true)
        try {
            // reload() は init と同等の挙動（body を巻き戻して再取得）
            // それに合わせて iter と表示側の集約済みをリセットする必要がある
            // (スナップショット表示中は行を消さず、届いてから差し替える)
            iter.current = 0
            if (!snapshotRef.current) setNotifications([])
            const hasMore = await readerRef.current.reload()
            const newNotifications = await summariseNotifications()
            if (snapshotRef.current) {
                swapToLive(hasMore, newNotifications)
                return
            }
            setHasMoreData(hasMore)
            setNotifications(newNotifications)
            // ユーザーにリフレッシュのフィードバックを見せるための短い待機
            await new Promise((resolve) => setTimeout(resolve, 500))
        } finally {
            setIsFetching(false)
        }
    }, [summariseNotifications, swapToLive])

    // ユーザー操作のpull-to-refreshだけ親へ通知する(復帰時の自動再取得は内部でonRefreshを直接呼ぶ)
    const { onPullToRefresh: notifyPullToRefresh } = props
    const onPullToRefresh = useCallback(async () => {
        notifyPullToRefresh?.()
        await onRefresh()
    }, [notifyPullToRefresh, onRefresh])

    // スナップショット表示のまま先頭取得に失敗していた場合、自ドメイン復帰時に無音で本物へ差し替える
    useEffect(() => {
        if (!homeStatus.online) return
        if (!snapshotRef.current || !initFailedRef.current) return
        initFailedRef.current = false
        // まだ届かなければスナップショット表示のまま(次の復帰で再試行)。reloadのrejectをunhandledにしない
        onRefresh().catch(() => {
            initFailedRef.current = true
        })
    }, [homeStatus.online, homeStatus.onlineSince, onRefresh])

    useEffect(() => {
        const el = scrollRef.current
        if (!el) return

        const handleScroll = () => {
            // PullToRefresh用にスクロール位置を記録
            scrollPositionRef.current = el.scrollTop

            if (el.scrollHeight - el.scrollTop - el.clientHeight < 500) {
                if (loadingRef.current) return
                if (!hasMoreData) return
                if (!readerRef.current) return
                // スナップショット表示中はreaderに本物の先頭ページが無い(先頭取得に失敗していれば空)ので追い読みしない
                if (snapshotRef.current) return

                loadingRef.current = true
                setLoading(true)
                readerRef.current
                    .readMore()
                    .then((hasMore) => {
                        setHasMoreData(hasMore)
                        return summariseNotifications()
                    })
                    .then((newNotifications) => {
                        if (newNotifications && newNotifications.length > 0) {
                            setNotifications((prev) => [...prev, ...newNotifications])
                        }
                    })
                    .catch((e) => {
                        console.error('Failed to read more', e)
                    })
                    .finally(() => {
                        loadingRef.current = false
                        setLoading(false)
                    })
            }
        }

        el.addEventListener('scroll', handleScroll)
        // コンテンツがコンテナを満たしていないとscrollイベントが発生せず次ページが永遠に読まれないため、
        // 読み込みが落ち着いたら一度だけ手動で判定する(不足していればreadMore→loadingが戻って再判定)。
        // 猶予は短く始めて判定でreadMoreが走るたびに倍にし(上限あり)、埋まった/読み切ったら初期値に戻す
        // スナップショット起動ではloading/hasMoreDataが差し替え前後で変わらないため、差し替え(snapshot解除)でも再判定する
        const fill = setTimeout(() => {
            if (loadingRef.current) return
            handleScroll()
            fillDelayRef.current = loadingRef.current
                ? Math.min(fillDelayRef.current * 2, FILL_DELAY_MAX)
                : FILL_DELAY_MIN
        }, fillDelayRef.current)
        return () => {
            el.removeEventListener('scroll', handleScroll)
            clearTimeout(fill)
        }
    }, [hasMoreData, loading, snapshot, summariseNotifications])

    return (
        <PullToRefresh positionRef={scrollPositionRef} isFetching={isFetching} onRefresh={onPullToRefresh}>
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    // ヘッダー（Notifications タイトルバー）と最初の通知の間に 5px の余白を設ける
                    paddingTop: '5px',
                    overflowX: 'hidden',
                    overflowY: 'auto',
                    // 読み込み後にスクロールバーが出て内容幅が変わらないよう、最初からガターを確保しておく
                    scrollbarGutter: 'stable',
                    touchAction: 'pan-y',
                    // iOS の慣性スクロール跨ね返りを抑制して PullToRefresh との干渉を防ぐ
                    overscrollBehaviorY: 'none'
                }}
                ref={scrollRef}
            >
                {props.header}
                <MessageSnapshotContext.Provider value={snapshot?.messages}>
                    {notifications.map((n) => (
                        <Fragment key={n.key}>
                            <ErrorBoundary FallbackComponent={RenderError}>
                                <VisibilityAuto
                                    style={{
                                        padding: `0 ${CssVar.space(3)}`,
                                        containIntrinsicSize: 'auto 80px',
                                        // スキップ中(画面外・Activity復帰直後)の行がflexで縮むと、Chromium系では復帰時に
                                        // 内容高が画面に満たずスクロール位置が0にクランプされる
                                        flexShrink: 0
                                    }}
                                >
                                    {n.type === 'summarised-like' && <SummarisedLike items={n.items} />}
                                    {n.type === 'summarised-reaction' && <SummarisedReaction items={n.items} />}
                                    {n.type === 'follow' && <FollowNotification item={n.items[0]} />}
                                    {n.type === 'bsky-follow' && <BskyFollowNotification item={n.items[0]} />}
                                    {n.type === 'readaccess' && <ReadAccessRequestNotification item={n.items[0]} />}
                                    {n.type === 'normal' && n.href && (
                                        <NormalNotification href={n.href} source={n.source} />
                                    )}
                                </VisibilityAuto>
                            </ErrorBoundary>
                            <Divider inset />
                        </Fragment>
                    ))}
                </MessageSnapshotContext.Provider>
                {loading && <Loading />}
                {!hasMoreData && (
                    <div
                        style={{
                            padding: '8px',
                            fontSize: '12px',
                            color: '#888',
                            width: '100%',
                            height: '100px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                        }}
                    >
                        -- End of Timeline --
                    </div>
                )}
            </div>
        </PullToRefresh>
    )
}

// Like の集約表示
// レイアウト: 左アイコンコラム (width: ICON_COLUMN_WIDTH, paddingLeft: ICON_COLUMN_PADDING_LEFT)
//            + 右コンテンツコラム (flex: 1, アバター/文言/プレビューを縦積み)
const SummarisedLike = (props: { items: Message<LikeAssociationSchema>[] }) => {
    const { t } = useTranslation('', { keyPrefix: 'components.notificationTimeline' })
    const navigate = useNavigate()

    // 集約グループ内の全 Message は同じ associationTarget を指している前提
    // （集約キーが `${associationTarget.uri}${KEY_SUFFIX_LIKE}` のため）
    const target = props.items[0].associationTarget
    const firstAuthorProfile = props.items[0].authorProfile

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'row',
                cursor: 'pointer'
            }}
            onClick={() => {
                if (target) {
                    navigate(postPath(target.uri))
                }
            }}
        >
            {/* 左カラム: 星アイコン */}
            <div
                style={{
                    width: ICON_COLUMN_WIDTH,
                    paddingLeft: ICON_COLUMN_PADDING_LEFT,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'flex-start',
                    // アバター行と視覚的に中央が揃うよう微調整
                    paddingTop: '2px'
                }}
            >
                <MdStar size={ICON_SIZE} style={{ opacity: 0.7 }} />
            </div>

            {/* 右カラム: アバター / 文言 / プレビュー */}
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    flex: 1,
                    // overflow:hidden を効かせて長いプレビューの ellipsis を機能させる
                    minWidth: 0
                }}
            >
                {/* アバター横並び */}
                <div style={{ display: 'flex', flexDirection: 'row', gap: '4px', flexWrap: 'wrap' }}>
                    {props.items.map((item) => (
                        <div
                            key={item.uri}
                            onClick={(e) => {
                                e.stopPropagation()
                                const link = item.value?.profileOverride?.link
                                if (link) {
                                    // ブリッジ経由(AP/Bluesky)のauthorはサービスアカウントなので、元ユーザーのプロフィールへ
                                    navigate(
                                        link.startsWith('https://bsky.app/profile/')
                                            ? '/bluesky/view/' +
                                                  encodeURIComponent(link.slice('https://bsky.app/profile/'.length))
                                            : '/activitypub/view/' + encodeURIComponent(link)
                                    )
                                } else if (item.authorUser) {
                                    navigate(
                                        profilePath(item.authorUser.ccid, item.authorProfileName, item.authorUser.alias)
                                    )
                                }
                            }}
                        >
                            <Avatar
                                ccid={item.author}
                                src={item.authorProfile?.avatar}
                                style={{ width: '32px', height: '32px' }}
                            />
                        </div>
                    ))}
                </div>

                {/* 文言 */}
                <div style={{ fontSize: '13px', opacity: 0.8 }}>
                    {props.items.length === 1 ? (
                        <span>{t('favorite', { name: firstAuthorProfile?.username ?? t('unknown') })}</span>
                    ) : (
                        <span>
                            {t('favoriteMany', {
                                name: firstAuthorProfile?.username ?? t('unknown'),
                                others: props.items.length - 1
                            })}
                        </span>
                    )}
                </div>

                {/* 対象投稿のプレビュー */}
                {target && (
                    <div
                        style={{
                            fontSize: '12px',
                            opacity: 0.6,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                        }}
                    >
                        <CfmRenderer
                            oneline
                            messagebody={target.value.body ?? ''}
                            emojiDict={target.value.emojis ?? {}}
                        />
                    </div>
                )}

                {target?.value.medias && <TargetThumbnails medias={target.value.medias} />}

                {!target && <div style={{ opacity: 0.5, fontSize: '12px' }}>{t('loading')}</div>}
            </div>
        </div>
    )
}

// お気に入り・リアクション対象の投稿に付いたメディアのサムネイル。
// 解除ボタンは置かず、flag付きは常にぼかしたまま出す
const TargetThumbnails = (props: { medias: NonNullable<MediaMessageSchema['medias']> }) => {
    const thumbs = props.medias.flatMap((media) => {
        const src = media.thumbnailURL ?? (media.mediaType.startsWith('image/') ? media.mediaURL : undefined)
        return src ? [{ media, src }] : []
    })
    if (thumbs.length === 0) return null

    return (
        <div style={{ display: 'flex', flexDirection: 'row', gap: '8px', flexWrap: 'wrap' }}>
            {thumbs.map(({ media, src }, i) => (
                <div
                    key={i}
                    style={{
                        width: '75px',
                        height: '75px',
                        borderRadius: '4px',
                        overflow: 'hidden',
                        backgroundColor: '#111'
                    }}
                >
                    {media.flag && media.blurhash ? (
                        <Blurhash
                            hash={media.blurhash}
                            height={'100%'}
                            width={'100%'}
                            punch={1}
                            resolutionX={32}
                            resolutionY={32}
                        />
                    ) : (
                        <CCImage
                            src={src}
                            maxWidth={media.flag ? 64 : 150}
                            alt=""
                            style={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'cover',
                                // scaleでブラー端の透けを隠す
                                ...(media.flag ? { filter: 'blur(24px)', transform: 'scale(1.2)' } : {})
                            }}
                        />
                    )}
                </div>
            ))}
        </div>
    )
}

// フォロー通知の表示 (#96)
// 集約せず 1 件ずつ表示する。対象投稿がないため、フォロワーのアバターと文言のみ。
// association の author = フォローした人。タップでその人のプロフィールへ。
const FollowNotification = (props: { item: Message<FollowAckSchema> }) => {
    const { t } = useTranslation('', { keyPrefix: 'components.notificationTimeline' })
    const navigate = useNavigate()

    const author = props.item.authorUser

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'row',
                cursor: 'pointer'
            }}
            onClick={() => {
                if (author) {
                    navigate(profilePath(author.ccid, undefined, author.alias))
                }
            }}
        >
            {/* 左カラム: フォローアイコン */}
            <div
                style={{
                    width: ICON_COLUMN_WIDTH,
                    paddingLeft: ICON_COLUMN_PADDING_LEFT,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'flex-start',
                    paddingTop: '2px'
                }}
            >
                <MdPersonAdd size={ICON_SIZE} style={{ opacity: 0.7 }} />
            </div>

            {/* 右カラム: アバター / 文言 */}
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    flex: 1,
                    minWidth: 0
                }}
            >
                <div style={{ display: 'flex', flexDirection: 'row', gap: '4px', flexWrap: 'wrap' }}>
                    <Avatar
                        ccid={props.item.author}
                        src={props.item.authorProfile?.avatar}
                        style={{ width: '32px', height: '32px' }}
                    />
                </div>

                <div style={{ fontSize: '13px', opacity: 0.8 }}>
                    <span>{t('follow', { name: props.item.authorProfile?.username ?? t('unknown') })}</span>
                </div>
            </div>
        </div>
    )
}

// Blueskyユーザーからのフォロー通知の表示
// 集約せず 1 件ずつ表示する。author はブリッジのサービスアカウントで、value はフォロワーの DID だけを持つ。
// 表示名・アバターは BlueskyRecord と同じくブリッジの resolve で表示時に解決する
// (ActivityPub ブリッジ同型: レコードは対象を指す URI だけを持ち、スナップショットは持たない)。
// タップでフォロワーの Bluesky プロフィールへ。
const BskyFollowNotification = (props: { item: Message<AtprotoFollowNotifySchema> }) => {
    const { client } = useClient()
    const did = props.item.value.did

    const profilePromise = useMemo(() => {
        return resolveBskyActor(client, did).catch(() => null)
    }, [client, did])

    return (
        <Suspense fallback={<BskyFollowNotificationRow did={did} />}>
            <BskyFollowNotificationResolved did={did} profilePromise={profilePromise} />
        </Suspense>
    )
}

const BskyFollowNotificationResolved = (props: { did: string; profilePromise: Promise<BskyProfile | null> }) => {
    const profile = use(props.profilePromise)
    return <BskyFollowNotificationRow did={props.did} profile={profile} />
}

// profile: undefined=解決中(名前はスケルトン) / null=解決失敗(DID をそのまま出す)
const BskyFollowNotificationRow = (props: { did: string; profile?: BskyProfile | null }) => {
    const { t } = useTranslation('', { keyPrefix: 'components.notificationTimeline' })
    const navigate = useNavigate()

    const name = props.profile?.displayName || props.profile?.handle || props.did

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'row',
                cursor: 'pointer'
            }}
            onClick={() => {
                navigate('/bluesky/view/' + encodeURIComponent(props.did))
            }}
        >
            {/* 左カラム: フォローアイコン */}
            <div
                style={{
                    width: ICON_COLUMN_WIDTH,
                    paddingLeft: ICON_COLUMN_PADDING_LEFT,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'flex-start',
                    paddingTop: '2px'
                }}
            >
                <MdPersonAdd size={ICON_SIZE} style={{ opacity: 0.7 }} />
            </div>

            {/* 右カラム: アバター / 文言 */}
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    flex: 1,
                    minWidth: 0
                }}
            >
                <div style={{ display: 'flex', flexDirection: 'row', gap: '4px', flexWrap: 'wrap' }}>
                    <Avatar ccid={props.did} src={props.profile?.avatar} style={{ width: '32px', height: '32px' }} />
                </div>

                <div style={{ fontSize: '13px', opacity: 0.8 }}>
                    {props.profile === undefined ? (
                        <Skeleton style={{ width: '12em', height: '1em' }} />
                    ) : (
                        <span>{t('bskyFollow', { name })}</span>
                    )}
                </div>
            </div>
        </div>
    )
}

// 閲覧リクエスト通知の表示
// 集約せず 1 件ずつ表示する。申請者のアバターと文言に加え、承認/無視ボタンを置く。
// 承認 = 対象documentのpolicy(restrict-readers)のentitiesに申請者を追加 → 申請associationを削除
// 無視 = 申請associationの削除のみ
const ReadAccessRequestNotification = (props: { item: Message<ReadAccessRequestAssociationSchema> }) => {
    const { t } = useTranslation('', { keyPrefix: 'components.notificationTimeline' })
    const { client } = useClient()
    const navigate = useNavigate()

    const author = props.item.authorUser

    const [targetInfo, setTargetInfo] = useState<{ kind: 'content' | 'profile' | 'timeline'; name: string }>({
        kind: 'content',
        name: ''
    })
    const [result, setResult] = useState<'granted' | 'ignored' | null>(null)
    const [working, setWorking] = useState(false)

    useEffect(() => {
        if (!client || !props.item.associate) return
        client.api
            .getDocument<any>(props.item.associate)
            .then((doc) => {
                if (doc.schema === Schemas.profile) {
                    setTargetInfo({ kind: 'profile', name: doc.value.username ?? '' })
                } else {
                    setTargetInfo({ kind: 'timeline', name: doc.value.name ?? '' })
                }
            })
            .catch(() => {
                // 対象が取得できなくてもフォールバック表示のまま続行
            })
    }, [client, props.item.associate])

    if (!props.item.associate) return null

    let targetLabel = t('targetContent')
    if (targetInfo.kind === 'profile') targetLabel = t('targetProfile', { name: targetInfo.name })
    if (targetInfo.kind === 'timeline') targetLabel = t('targetTimeline', { name: targetInfo.name })

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'row',
                cursor: 'pointer'
            }}
            onClick={() => {
                if (author) {
                    navigate(profilePath(author.ccid, undefined, author.alias))
                }
            }}
        >
            {/* 左カラム: 鍵アイコン */}
            <div
                style={{
                    width: ICON_COLUMN_WIDTH,
                    paddingLeft: ICON_COLUMN_PADDING_LEFT,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'flex-start',
                    paddingTop: '2px'
                }}
            >
                <MdLock size={ICON_SIZE} style={{ opacity: 0.7 }} />
            </div>

            {/* 右カラム: アバター / 文言 / ボタン */}
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    flex: 1,
                    minWidth: 0
                }}
            >
                <div style={{ display: 'flex', flexDirection: 'row', gap: '4px', flexWrap: 'wrap' }}>
                    <Avatar
                        ccid={props.item.author}
                        src={props.item.authorProfile?.avatar}
                        style={{ width: '32px', height: '32px' }}
                    />
                </div>

                <div style={{ fontSize: '13px', opacity: 0.8 }}>
                    <span>
                        {t('readAccessRequest', {
                            name: props.item.authorProfile?.username ?? t('unknown'),
                            target: targetLabel
                        })}
                    </span>
                </div>

                {result === null ? (
                    <div
                        style={{ display: 'flex', flexDirection: 'row', gap: CssVar.space(1) }}
                        onClick={(e) => {
                            e.stopPropagation()
                        }}
                    >
                        <Button
                            variant="contained"
                            disabled={working}
                            onClick={async () => {
                                setWorking(true)
                                try {
                                    await client.grantReadAccess(props.item.associate!, props.item.author)
                                    await client.api.delete(props.item.uri)
                                    setResult('granted')
                                } finally {
                                    setWorking(false)
                                }
                            }}
                        >
                            {t('grant')}
                        </Button>
                        <Button
                            variant="outlined"
                            disabled={working}
                            onClick={async () => {
                                setWorking(true)
                                try {
                                    await client.api.delete(props.item.uri)
                                    setResult('ignored')
                                } finally {
                                    setWorking(false)
                                }
                            }}
                        >
                            {t('ignore')}
                        </Button>
                    </div>
                ) : (
                    <Text variant="caption" style={{ opacity: 0.7 }}>
                        {result === 'granted' ? t('granted') : t('ignored')}
                    </Text>
                )}
            </div>
        </div>
    )
}

// Reaction の集約表示
// レイアウト: 左アイコンコラム (width: ICON_COLUMN_WIDTH, paddingLeft: ICON_COLUMN_PADDING_LEFT)
//            + 右コンテンツコラム (絵文字ごとのグループ / 文言 / プレビューを縦積み)
const SummarisedReaction = (props: { items: Message<ReactionAssociationSchema>[] }) => {
    const { t } = useTranslation('', { keyPrefix: 'components.notificationTimeline' })
    const navigate = useNavigate()

    const target = props.items[0].associationTarget
    const firstAuthorProfile = props.items[0].authorProfile

    // imageUrl ごとに再グルーピング（同じ投稿に対する異なる絵文字リアクションをまとめる）
    const reactions: Record<string, Message<ReactionAssociationSchema>[]> = {}
    for (const item of props.items) {
        const url = item.value?.imageUrl ?? ''
        if (url in reactions) {
            reactions[url].push(item)
        } else {
            reactions[url] = [item]
        }
    }

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'row',
                cursor: 'pointer'
            }}
            onClick={() => {
                if (target) {
                    navigate(postPath(target.uri))
                }
            }}
        >
            {/* 左カラム: リアクションアイコン */}
            <div
                style={{
                    width: ICON_COLUMN_WIDTH,
                    paddingLeft: ICON_COLUMN_PADDING_LEFT,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'flex-start',
                    paddingTop: '2px'
                }}
            >
                <MdEmojiEmotions size={ICON_SIZE} style={{ opacity: 0.7 }} />
            </div>

            {/* 右カラム: 絵文字グループ / 文言 / プレビュー */}
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    flex: 1,
                    minWidth: 0
                }}
            >
                {/* 絵文字ごとのグループ */}
                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'row',
                        gap: '8px',
                        flexWrap: 'wrap'
                    }}
                >
                    {Object.entries(reactions).map(([url, group]) => (
                        <div
                            key={url}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                                flexWrap: 'wrap'
                            }}
                        >
                            {url && <CCImage src={url} maxHeight={128} style={{ height: '32px' }} alt="" />}
                            {group.map((item) => (
                                <div
                                    key={item.uri}
                                    onClick={(e) => {
                                        e.stopPropagation()
                                        const link = item.value?.profileOverride?.link
                                        if (link) {
                                            // ブリッジ経由(AP/Bluesky)のauthorはサービスアカウントなので、元ユーザーのプロフィールへ
                                            navigate(
                                                link.startsWith('https://bsky.app/profile/')
                                                    ? '/bluesky/view/' +
                                                          encodeURIComponent(
                                                              link.slice('https://bsky.app/profile/'.length)
                                                          )
                                                    : '/activitypub/view/' + encodeURIComponent(link)
                                            )
                                        } else if (item.authorUser) {
                                            navigate(
                                                profilePath(
                                                    item.authorUser.ccid,
                                                    item.authorProfileName,
                                                    item.authorUser.alias
                                                )
                                            )
                                        }
                                    }}
                                >
                                    <Avatar
                                        ccid={item.author}
                                        src={item.authorProfile?.avatar}
                                        style={{ width: '32px', height: '32px' }}
                                    />
                                </div>
                            ))}
                        </div>
                    ))}
                </div>

                {/* 文言 */}
                <div style={{ fontSize: '13px', opacity: 0.8 }}>
                    {props.items.length === 1 ? (
                        <span>{t('reaction', { name: firstAuthorProfile?.username ?? t('unknown') })}</span>
                    ) : (
                        <span>
                            {t('reactionMany', {
                                name: firstAuthorProfile?.username ?? t('unknown'),
                                others: props.items.length - 1
                            })}
                        </span>
                    )}
                </div>

                {/* 対象投稿のプレビュー */}
                {target && (
                    <div
                        style={{
                            fontSize: '12px',
                            opacity: 0.6,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                        }}
                    >
                        <CfmRenderer
                            oneline
                            messagebody={target.value.body ?? ''}
                            emojiDict={target.value.emojis ?? {}}
                        />
                    </div>
                )}

                {target?.value.medias && <TargetThumbnails medias={target.value.medias} />}

                {!target && <div style={{ opacity: 0.5, fontSize: '12px' }}>{t('loading')}</div>}
            </div>
        </div>
    )
}

// Reply / Mention 等の単発通知。内側の本文メッセージにFooter(fav/リアクション)が出る。
// 通知欄はQueryTimelineの外なので、リアクション時のqt.update(メッセージキャッシュ破棄)が素通りして
// useOptimisticのrevertで表示が巻き戻る。Post.tsxと同様にここで破棄+再レンダーを肩代わりし、
// transition内でネストしたMessageContainerが新鮮な値を取り直せるようにする
const NormalNotification = (props: { href: string; source?: string }) => {
    const { client } = useClient()
    const [, bumpRevision] = useReducer((x: number) => x + 1, 0)
    const refreshMessageCache = useCallback(
        (href: string) => {
            client.invalidateMessage(href)
            bumpRevision()
        },
        [client]
    )

    const queryTimeline = useMemo(() => ({ update: refreshMessageCache }), [refreshMessageCache])

    return (
        <QueryTimelineContext.Provider value={queryTimeline}>
            <Suspense fallback={<MessageSkeleton />}>
                <MessageContainer uri={props.href} source={props.source} />
            </Suspense>
        </QueryTimelineContext.Provider>
    )
}
