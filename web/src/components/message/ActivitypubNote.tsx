import { Suspense, use, useMemo } from 'react'
import type { ApObject } from '../../utils/activitypub'
import { parseBridgeNoteURL, resolveApObject } from '../../utils/activitypub'
import { MessageLayout } from './MessageLayout'
import { Avatar, CssVar, Skeleton, Text } from '@concrnt/ui'
import { ExternalLink } from '../ExternalLink'
import { GfmRenderer } from '../GfmRenderer'
import { MfmRenderer } from '../MfmRenderer'
import { type EmojiLite } from '../CfmRenderer'
import { TimeDiff } from '../TimeDiff'
import { useNavigate } from 'react-router-dom'
import { useClient } from '../../contexts/Client'
import { MessageSkeleton } from './MessageSkeleton'
import { NotFoundError } from '@concrnt/client'
import type { ApNoteSchema, Message, RerouteMessageSchema } from '@concrnt/worldlib'
import { postPath } from '@concrnt/worldlib'
import { MessageFooter } from './Footer'
import { CollapsibleBody } from './CollapsibleBody'
import { TranslatableBody } from './TranslatableBody'
import { RenderedBody } from './RenderedBody'
import { MessageTranslationProvider } from '../../contexts/MessageTranslation'
import { RenderedBodyProvider } from '../../contexts/RenderedBody'
import { ErrorNotice } from './ErrorNotice'
import { AutoSummary } from '../AutoSummary'
import { MediaGallery } from '../MediaGallery/main'
import { usePreference } from '../../contexts/Preference'
import { MdLock, MdMail, MdOpenInNew } from 'react-icons/md'
import { SiActivitypub } from 'react-icons/si'
import { useTranslation } from 'react-i18next'
import { ErrorBoundary } from 'react-error-boundary'
import { RenderError } from './RenderError'
import { MessageContainer } from './main'
import { ActivitypubNoteOneline } from './ActivitypubNoteOneline'
import { OnelineMessageLayout } from './OnelineLayout'

interface Props {
    actorURL?: string
    noteURL: string
    message?: Message<ApNoteSchema>
    forceExpanded?: boolean
    detail?: boolean
    disableFooterAndLink?: boolean
    rerouted?: Message<RerouteMessageSchema>
}

export const ActivitypubNote = (props: Props) => {
    const { client } = useClient()

    const notePromise = useMemo(() => {
        return resolveApObject(client, props.noteURL).catch((e) => (e instanceof Error ? e : new Error(String(e))))
    }, [client, props.noteURL])

    const authorPromise = useMemo(() => {
        if (props.actorURL) return resolveApObject(client, props.actorURL).catch(() => null)
        // actorURL不明(裸URLのAnnounce等)の場合はノート解決後のattributedToから辿る
        return notePromise.then((n) =>
            n && !(n instanceof Error) && n.attributedTo
                ? resolveApObject(client, n.attributedTo).catch(() => null)
                : null
        )
    }, [client, props.actorURL, notePromise])

    return (
        <Suspense fallback={<MessageSkeleton />}>
            <Note
                notePromise={notePromise}
                authorPromise={authorPromise}
                noteURL={props.noteURL}
                message={props.message}
                forceExpanded={props.forceExpanded}
                detail={props.detail}
                rerouted={props.rerouted}
                disableFooterAndLink={props.disableFooterAndLink}
            />
        </Suspense>
    )
}

const Note = (props: {
    notePromise: Promise<ApObject | Error | null>
    authorPromise: Promise<ApObject | null>
    noteURL: string
    message?: Message<ApNoteSchema>
    forceExpanded?: boolean
    detail?: boolean
    disableFooterAndLink?: boolean
    rerouted?: Message<RerouteMessageSchema>
}) => {
    const { t } = useTranslation('', { keyPrefix: 'components.activitypubNote' })
    const navigate = useNavigate()
    const [showMessageURI] = usePreference('showMessageURI')

    const note = use(props.notePromise)
    const author = use(props.authorPromise)

    if (!note || note instanceof Error) {
        // nullはnegative cacheヒット(=404由来)。404以外のエラーは接続系として文言を分ける
        const unreachable = note instanceof Error && !(note instanceof NotFoundError)
        return (
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: CssVar.space(1),
                    padding: CssVar.space(2)
                }}
            >
                <ErrorNotice
                    message={unreachable ? t('fetchFailed') : t('unavailable')}
                    detail={
                        props.noteURL +
                        '\n' +
                        (note instanceof Error ? (note.stack ?? note.message) : 'negative cache hit')
                    }
                />
                <ExternalLink
                    href={props.noteURL}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: CssVar.space(1),
                        fontSize: '0.8rem',
                        color: CssVar.contentLink,
                        textDecoration: 'none'
                    }}
                >
                    <MdOpenInNew size={14} />
                    {t('openRemote')}
                </ExternalLink>
            </div>
        )
    }

    const visibility = note.getVisibility(author?.followers)
    const medias = note.getMedias()

    // ネイティブのReplyMessageと同様に、リプライ元を1行表示で上に出す。
    // inReplyToがブリッジ配下のURL(concrnt投稿へのリプライ)ならネイティブのonelineへ、それ以外はAPノートのonelineへ
    const inReplyTo = note.getInReplyTo()
    const nativeReplyTarget = inReplyTo ? parseBridgeNoteURL(inReplyTo) : null

    const emojiDict: Record<string, EmojiLite> = {}
    for (const tag of note.getTags()) {
        if (tag.type !== 'Emoji' || !tag.name) continue
        const icon = Array.isArray(tag.icon) ? tag.icon[0] : tag.icon
        if (icon?.url) emojiDict[tag.name.replace(/:/g, '')] = { imageURL: icon.url }
    }

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column'
            }}
        >
            {inReplyTo && (
                <ErrorBoundary FallbackComponent={RenderError}>
                    {nativeReplyTarget ? (
                        <Suspense
                            fallback={
                                <OnelineMessageLayout left={<Skeleton style={{ width: '48px', height: '18px' }} />}>
                                    <Skeleton style={{ flex: 1, height: '1em' }} />
                                </OnelineMessageLayout>
                            }
                        >
                            <MessageContainer oneline uri={nativeReplyTarget} />
                        </Suspense>
                    ) : (
                        <ActivitypubNoteOneline noteURL={inReplyTo} />
                    )}
                </ErrorBoundary>
            )}
            <MessageLayout
                detail={props.detail}
                onClick={
                    props.disableFooterAndLink
                        ? undefined
                        : () => {
                              // concrnt側のメッセージがあればネイティブ同等の詳細ビュー(リプライ/リアクション一覧付き)へ
                              if (props.message) {
                                  navigate(postPath(props.message.uri))
                              } else {
                                  navigate('/activitypub/view/' + encodeURIComponent(note.id))
                              }
                          }
                }
                left={
                    <div
                        onClick={(e) => {
                            e.stopPropagation()
                            if (props.disableFooterAndLink) return
                            if (note.attributedTo)
                                navigate('/activitypub/view/' + encodeURIComponent(note.attributedTo))
                        }}
                    >
                        <Avatar
                            ccid={note.attributedTo ?? ''}
                            src={author?.getIcons()[0]?.url}
                            style={{ width: '48px', height: '48px' }}
                        />
                    </div>
                }
                headerLeft={
                    <span
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: CssVar.space(1),
                            overflow: 'hidden',
                            whiteSpace: 'nowrap'
                        }}
                    >
                        <Text
                            style={{
                                fontWeight: 'bold',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis'
                            }}
                        >
                            {author?.name ?? author?.preferredUsername ?? 'Unknown'}
                        </Text>
                        <SiActivitypub size={14} style={{ flexShrink: 0 }} title="ActivityPub" />
                        {author?.getHandle() && (
                            <span
                                style={{
                                    fontSize: '0.75rem',
                                    opacity: 0.7,
                                    // 幅が足りないときは名前より先にこちらを見切る
                                    flexShrink: 1000,
                                    minWidth: 0,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis'
                                }}
                            >
                                {author.getHandle()}
                            </span>
                        )}
                    </span>
                }
                headerRight={
                    <span
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: CssVar.space(1),
                            flexShrink: 0,
                            whiteSpace: 'nowrap'
                        }}
                    >
                        {visibility === 'followers' && (
                            <MdLock size={14} style={{ opacity: 0.7 }} title="フォロワー限定" />
                        )}
                        {visibility === 'direct' && <MdMail size={14} style={{ opacity: 0.7 }} title="ダイレクト" />}
                        {note.published && <TimeDiff date={new Date(note.published)} />}
                    </span>
                }
            >
                <RenderedBodyProvider>
                    <MessageTranslationProvider>
                        <CollapsibleBody forceExpanded={props.forceExpanded}>
                            <AutoSummary>
                                <TranslatableBody>
                                    <RenderedBody>
                                        {note._misskey_content ? (
                                            <MfmRenderer messagebody={note._misskey_content} emojiDict={emojiDict} />
                                        ) : (
                                            <GfmRenderer messagebody={note.content ?? ''} emojiDict={emojiDict} />
                                        )}
                                    </RenderedBody>
                                </TranslatableBody>
                            </AutoSummary>
                        </CollapsibleBody>
                        {medias.length > 0 && <MediaGallery medias={medias} messageURI={props.message?.uri} />}
                        {props.detail && (
                            <ExternalLink
                                href={note.url ?? note.id}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: CssVar.space(1),
                                    fontSize: '0.8rem',
                                    color: CssVar.contentLink,
                                    textDecoration: 'none'
                                }}
                            >
                                <MdOpenInNew size={14} />
                                {t('openRemote')}
                            </ExternalLink>
                        )}
                        {showMessageURI && <Text variant="caption">{props.noteURL}</Text>}
                        {props.message && !props.disableFooterAndLink && (
                            <MessageFooter message={props.message} rerouted={props.rerouted} />
                        )}
                    </MessageTranslationProvider>
                </RenderedBodyProvider>
            </MessageLayout>
        </div>
    )
}
