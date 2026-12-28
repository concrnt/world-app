import { Button, Confirm, ListItem, Text, Tooltip, useAnchor } from '@concrnt/ui'
import { useTranslation } from 'react-i18next'
import { CDID, parseCCURI } from '@concrnt/client'
import type { LikeAssociationSchema } from '@concrnt/worldlib'
import { Association, Schemas, type Message, type RerouteMessageSchema, postPath } from '@concrnt/worldlib'
import { useClient } from '../../contexts/Client'
import { useComposer } from '../../contexts/Composer'
import { usePostContext } from '../../contexts/PostContext'
import { useHaptics } from '../../contexts/Haptics'
import { startTransition, useOptimistic, useState, type CSSProperties } from 'react'
import { Select } from '../Select'
import { Report } from '../Report'
import { MessageInspector } from './MessageInspector'
import { AssociationUserRow } from './AssociationUserRow'

import { MdStar } from 'react-icons/md'
import { MdStarOutline } from 'react-icons/md'
import { MdReply } from 'react-icons/md'
import { MdRepeat } from 'react-icons/md'
import { MdMoreHoriz } from 'react-icons/md'
import { MdAddReaction } from 'react-icons/md'
import { Drawer } from '../Drawer'
import { useEmojiPicker } from '../../contexts/EmojiPicker'
import type { ReactionState } from './Footer'
import { useQueryTimelineContext } from '../QueryTimeline'
import { useIsMobile } from '../../hooks/useIsMobile'
import { CssVar } from '../../types/Theme'
import { useMessageTranslation } from '../../contexts/MessageTranslation'
import { MdOpenInNew } from 'react-icons/md'
import { MdContentCopy, MdDelete, MdFlag, MdCode, MdLink, MdPlaylistRemove, MdShare, MdTranslate } from 'react-icons/md'
import { usePreference } from '../../contexts/Preference'

interface Props {
    message: Message<any>
    rerouted?: Message<RerouteMessageSchema>
    updateReactionState: React.Dispatch<React.SetStateAction<ReactionState>>
}

const actionStyle: CSSProperties = {
    justifyContent: 'flex-start',
    minWidth: '44px',
    height: '28px',
    padding: '0 4px',
    fontSize: '13px',
    fontVariantNumeric: 'tabular-nums',
    color: CssVar.contentTextDim
}

interface LikeState {
    ownLike: Association<LikeAssociationSchema> | undefined
    count: number
}

export const MessageActions = (props: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'components.messageActions' })
    const { client } = useClient()
    const { hapticLight, hapticSuccess } = useHaptics()
    const composer = useComposer()
    const postCtx = usePostContext()
    const [menuOpen, setMenuOpen] = useState(false)
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
    const [unpublishCandidates, setUnpublishCandidates] = useState<Array<{ uri: string; name: string }>>([])
    const [unpublishSelectOpen, setUnpublishSelectOpen] = useState(false)
    const [unpublishTarget, setUnpublishTarget] = useState<{ uri: string; name: string } | null>(null)
    const [reportOpen, setReportOpen] = useState(false)
    const [inspectorOpen, setInspectorOpen] = useState(false)
    const [developerMode] = usePreference('developerMode')
    const emojiPicker = useEmojiPicker()
    const qt = useQueryTimelineContext()
    const menuAnchor = useAnchor()
    const reactionAnchor = useAnchor()
    const isMobile = useIsMobile()
    const [linkCopied, setLinkCopied] = useState(false)
    const [sourceCopied, setSourceCopied] = useState(false)
    // 本文の翻訳(翻訳APIが無い環境ではGoogle翻訳を外部で開く)。状態は本文側(TranslatableBody)と共有
    const messageTranslation = useMessageTranslation()

    // シェア用URLはデプロイ先ホストに関わらずconcrnt.world固定(OGP対応がconcrnt.worldのみのため)
    const shareURL = 'https://concrnt.world' + postPath(props.message.uri, props.message.authorUser?.alias)

    const replyCount = props.message.associationCounts?.[Schemas.replyAssociation] ?? 0
    const rerouteCount = props.message.associationCounts?.[Schemas.rerouteAssociation] ?? 0

    const [likeState, updateLikeState] = useOptimistic<LikeState>({
        ownLike: props.message.ownAssociations.find((a) => a.schema === Schemas.likeAssociation),
        count: props.message.associationCounts?.[Schemas.likeAssociation] ?? 0
    })

    const messageHref = props.message.key ?? props.message.uri

    // hoverでいいねした人をtooltip表示する(MessageReactionsと同様、hoverのたびに再フェッチして上書き)
    const [likeMembers, setLikeMembers] = useState<Array<Association<LikeAssociationSchema>> | undefined>(undefined)
    const loadLikeMembers = async () => {
        if (!client) return
        const sds = await client.api
            .getAssociationsAll(props.message.uri, { schema: Schemas.likeAssociation })
            .catch((e) => {
                console.error('Failed to fetch like members:', e)
                return []
            })
        setLikeMembers(sds.map((sd) => Association.fromSignedDocument(sd)) as Array<Association<LikeAssociationSchema>>)
    }

    // commit完了後、transitionが終わる(=useOptimisticがrevertする)前に
    // メッセージ本体を再取得してベース値をサーバー状態に揃える。
    // これをsocketイベント任せにすると、イベントがcommit応答より遅れたときに
    // 一瞬いいね/リアクションが消える
    const refreshMessage = async () => {
        if (props.rerouted) {
            // リルート経由の場合: タイムライン項目のhrefはリルート文書のもの。
            // qt.update(=invalidateMessage)がリルート文書とそのtargetの両キャッシュを破棄するので、
            // 再レンダリングがuse()する両方を再取得してtransition内で解決させる
            const rerouteHref = props.rerouted.key ?? props.rerouted.uri
            qt.update(rerouteHref)
            await client?.getMessage(props.message.uri, props.message.hint).catch(() => null)
            await client?.getMessage(rerouteHref, props.rerouted.hint).catch(() => null)
        } else {
            qt.update(messageHref)
            await client?.getMessage(messageHref, props.message.hint).catch(() => null)
        }
    }

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                flexShrink: 0
            }}
        >
            {/* リプライボタン */}
            <Button
                variant="text"
                onClick={(e) => {
                    e.stopPropagation()
                    // 元メッセージのコミュニティ投稿先を抽出（homeタイムラインは除外）
                    const communityDestinations =
                        props.message.distributes?.filter(
                            (uri) =>
                                !uri.includes('/main/home-timeline') &&
                                !uri.includes('/main/activity-timeline') &&
                                !uri.includes('/main/notify-timeline')
                        ) ?? []
                    // 候補は省略してknownCommunities全体にする(投稿先は元メッセージの配信先に限らない)
                    composer.open(communityDestinations, 'reply', props.message)
                }}
                style={actionStyle}
            >
                <MdReply size={18} />
                {replyCount > 0 && <span>{replyCount}</span>}
            </Button>

            {/* リルートボタン */}
            <Button
                variant="text"
                onClick={(e) => {
                    e.stopPropagation()
                    // リルート先は現在開いているビューのデフォルト投稿先。文脈のないページではホームのみ
                    composer.open(postCtx.destinations, 'reroute', props.message, postCtx.profile)
                }}
                style={actionStyle}
            >
                <MdRepeat size={18} />
                {rerouteCount > 0 && <span>{rerouteCount}</span>}
            </Button>

            {/* いいねボタン */}
            <Tooltip
                disabled={likeState.count === 0}
                onOpen={loadLikeMembers}
                content={
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {likeMembers === undefined ? (
                            <span style={{ fontSize: '12px' }}>...</span>
                        ) : (
                            likeMembers.map((member) => <AssociationUserRow key={member.ccfs} association={member} />)
                        )}
                    </div>
                }
            >
                <Button
                    variant="text"
                    onClick={(e) => {
                        e.stopPropagation()
                        if (!client) return
                        hapticLight()
                        if (likeState.ownLike) {
                            startTransition(async () => {
                                updateLikeState((prev: LikeState): LikeState => {
                                    return {
                                        ownLike: undefined,
                                        count: prev.count - 1
                                    }
                                })
                                if (likeState.ownLike) {
                                    await likeState.ownLike.delete(client)
                                    await refreshMessage()
                                }
                            })
                        } else {
                            startTransition(async () => {
                                updateLikeState((prev: LikeState): LikeState => {
                                    return {
                                        ownLike: new Association('dummy', {
                                            kind: 'association',
                                            schema: Schemas.likeAssociation,
                                            value: {},
                                            author: client.ccid,
                                            createdAt: new Date()
                                        }),
                                        count: prev.count + 1
                                    }
                                })
                                await props.message.favorite(client)
                                await refreshMessage()
                            })
                        }
                    }}
                    style={actionStyle}
                >
                    {likeState.ownLike ? <MdStar size={18} color="gold" /> : <MdStarOutline size={18} />}
                    {likeState.count > 0 && <span>{likeState.count}</span>}
                </Button>
            </Tooltip>
            {/* リアクションボタン */}
            <Button
                variant="text"
                onClick={(e) => {
                    e.stopPropagation()
                    if (!client) return
                    emojiPicker.open((emoji) => {
                        hapticLight()

                        startTransition(async () => {
                            props.updateReactionState((prev: ReactionState): ReactionState => {
                                const imageUrl = emoji.imageURL
                                const shortcode = emoji.shortcode
                                return {
                                    reactionCounts: {
                                        ...prev.reactionCounts,
                                        [imageUrl]: (prev.reactionCounts[imageUrl] || 0) + 1
                                    },
                                    ownReactions: {
                                        ...prev.ownReactions,
                                        [imageUrl]: new Association('dummy', {
                                            kind: 'association',
                                            author: client.ccid,
                                            schema: Schemas.reactionAssociation,
                                            value: {
                                                imageUrl,
                                                shortcode
                                            },
                                            createdAt: new Date()
                                        })
                                    }
                                }
                            })

                            await props.message.reaction(client, emoji.shortcode, emoji.imageURL).catch((err) => {
                                console.error('Failed to add reaction:', err)
                            })
                            await refreshMessage()
                        })

                        emojiPicker.close()
                    }, reactionAnchor)
                }}
                style={{ ...actionStyle, anchorName: reactionAnchor }}
            >
                <MdAddReaction size={18} />
            </Button>
            {/* メニュー */}
            <Button
                variant="text"
                onClick={(e) => {
                    e.stopPropagation()
                    setMenuOpen(true)
                    // 外せるのは自分の名前空間のタイムラインか、moderationポリシーでモデレーターに指定されたもの
                    void Promise.all(
                        (props.message.distributes ?? []).map(async (uri) => {
                            const timeline = await client.getTimeline(uri)
                            const moderators: string[] =
                                timeline?.policy?.entries?.find(
                                    (e) => e.url === 'https://policy.concrnt.world/t/moderation.json'
                                )?.params?.moderators ?? []
                            if (parseCCURI(uri).owner !== client.ccid && !moderators.includes(client.ccid)) return []
                            // ホームタイムラインには名前が無い
                            const name =
                                timeline?.shortname?.trim() ||
                                timeline?.name ||
                                (uri.endsWith('/home-timeline') ? t('homeTimeline') : uri)
                            return [{ uri, name }]
                        })
                    ).then((candidates) => setUnpublishCandidates(candidates.flat()))
                }}
                style={{ ...actionStyle, anchorName: menuAnchor }}
            >
                <MdMoreHoriz size={18} />
            </Button>
            <Select
                open={menuOpen}
                onClose={() => setMenuOpen(false)}
                anchor={menuAnchor}
                options={[
                    // v1踏襲: モバイル幅はOSのシェアシート、それ以外はリンクのコピー
                    isMobile && typeof navigator.share === 'function' ? (
                        <ListItem
                            key="share"
                            startIcon={<MdShare size={24} />}
                            onClick={() => {
                                navigator
                                    .share({
                                        title: props.message.value.body ?? '',
                                        text: props.message.value.body ?? '',
                                        url: shareURL
                                    })
                                    .catch(() => {})
                                setMenuOpen(false)
                            }}
                        >
                            <Text>{t('share')}</Text>
                        </ListItem>
                    ) : (
                        <ListItem
                            key="copyLink"
                            startIcon={<MdLink size={24} />}
                            onClick={() => {
                                void navigator.clipboard?.writeText(shareURL)
                                setLinkCopied(true)
                                setTimeout(() => {
                                    setLinkCopied(false)
                                    setMenuOpen(false)
                                }, 800)
                            }}
                        >
                            <Text>{linkCopied ? t('linkCopied') : t('copyLink')}</Text>
                        </ListItem>
                    ),
                    <ListItem
                        key="copyText"
                        startIcon={<MdContentCopy size={24} />}
                        onClick={() => {
                            if (props.message.value.body) {
                                void navigator.clipboard?.writeText(props.message.value.body)
                            }
                            setSourceCopied(true)
                            setTimeout(() => {
                                setSourceCopied(false)
                                setMenuOpen(false)
                            }, 800)
                        }}
                    >
                        <Text>{sourceCopied ? t('linkCopied') : t('copyText')}</Text>
                    </ListItem>,
                    ...(messageTranslation?.mode === 'native'
                        ? [
                              <ListItem
                                  key="translate"
                                  startIcon={<MdTranslate size={24} />}
                                  onClick={() => {
                                      if (messageTranslation.translated) messageTranslation.undo()
                                      else messageTranslation.translate()
                                      setMenuOpen(false)
                                  }}
                              >
                                  <Text>{messageTranslation.translated ? t('hideTranslation') : t('translate')}</Text>
                              </ListItem>
                          ]
                        : []),
                    ...(messageTranslation?.mode === 'external'
                        ? [
                              // ListItem(ButtonBase)の内側にリンクを置くとクリックが届かないので、項目自体で外部ブラウザを開く
                              <ListItem
                                  key="translateExternal"
                                  startIcon={<MdTranslate size={24} />}
                                  onClick={() => {
                                      window.open(messageTranslation.externalUrl(), '_blank', 'noopener,noreferrer')
                                      setMenuOpen(false)
                                  }}
                              >
                                  <Text style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                      {t('openGoogleTranslate')}
                                      <MdOpenInNew size={14} />
                                  </Text>
                              </ListItem>
                          ]
                        : []),
                    ...(unpublishCandidates.length > 0
                        ? [
                              <ListItem
                                  key="unpublish"
                                  startIcon={<MdPlaylistRemove size={24} />}
                                  onClick={() => {
                                      setMenuOpen(false)
                                      setUnpublishSelectOpen(true)
                                  }}
                              >
                                  <Text>{t('unpublishMenu')}</Text>
                              </ListItem>
                          ]
                        : []),
                    ...(props.message.author === client.ccid
                        ? [
                              <ListItem
                                  key="delete"
                                  startIcon={<MdDelete size={24} color={CssVar.uiError} />}
                                  onClick={() => {
                                      setMenuOpen(false)
                                      setDeleteConfirmOpen(true)
                                  }}
                              >
                                  <Text style={{ color: CssVar.uiError }}>{t('delete')}</Text>
                              </ListItem>
                          ]
                        : [
                              <ListItem
                                  key="abuse"
                                  startIcon={<MdFlag size={24} color={CssVar.uiError} />}
                                  onClick={() => setReportOpen(true)}
                              >
                                  <Text style={{ color: CssVar.uiError }}>{t('report')}</Text>
                              </ListItem>
                          ]),
                    ...(developerMode
                        ? [
                              <ListItem
                                  key="inspect"
                                  startIcon={<MdCode size={24} />}
                                  onClick={() => {
                                      setInspectorOpen(true)
                                      setMenuOpen(false)
                                  }}
                              >
                                  <Text>{t('inspector')}</Text>
                              </ListItem>
                          ]
                        : [])
                ]}
            />
            <Select
                open={unpublishSelectOpen}
                onClose={() => setUnpublishSelectOpen(false)}
                title={t('confirmUnpublish')}
                anchor={menuAnchor}
                options={unpublishCandidates.map((candidate) => (
                    <ListItem
                        key={candidate.uri}
                        onClick={() => {
                            setUnpublishSelectOpen(false)
                            setUnpublishTarget(candidate)
                        }}
                    >
                        <Text>{candidate.name}</Text>
                    </ListItem>
                ))}
            />
            <Confirm
                open={deleteConfirmOpen}
                onClose={() => setDeleteConfirmOpen(false)}
                title={t('confirmDelete')}
                description={t('confirmDeleteDescription')}
                confirmText={t('delete')}
                onConfirm={() => {
                    void client?.api.delete(props.message.uri).then(() => {
                        qt.remove?.(props.message.uri)
                        hapticSuccess()
                    })
                    setMenuOpen(false)
                }}
            />
            <Confirm
                open={unpublishTarget !== null}
                onClose={() => setUnpublishTarget(null)}
                title={t('confirmUnpublish')}
                description={t('confirmUnpublishDescription', { name: unpublishTarget?.name })}
                confirmText={t('unpublish')}
                onConfirm={() => {
                    if (!unpublishTarget) return
                    // 配信先には core が <timeline>/<href のハッシュCDID> の参照レコードを作っているので、それを消す
                    void client.api
                        .delete(`${unpublishTarget.uri}/${CDID.newFromStringX(messageHref).toString()}`)
                        .then(() => {
                            qt.remove?.(messageHref)
                            hapticSuccess()
                        })
                }}
            />
            <Drawer open={reportOpen} onClose={() => setReportOpen(false)}>
                <Report
                    targetURI={props.message.uri}
                    onSend={() => {
                        setReportOpen(false)
                        setMenuOpen(false)
                        hapticSuccess()
                    }}
                />
            </Drawer>
            <Drawer open={inspectorOpen} onClose={() => setInspectorOpen(false)}>
                <MessageInspector message={props.message} />
            </Drawer>
        </div>
    )
}
