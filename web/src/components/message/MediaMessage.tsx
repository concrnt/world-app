import type { MessageProps } from './types'
import type { MediaMessageSchema } from '@concrnt/worldlib'
import { postPath, profilePath } from '@concrnt/worldlib'

import { Avatar, CssVar } from '@concrnt/ui'
import { CfmRenderer } from '../CfmRenderer'

import { MessageLayout } from './MessageLayout'
import { MessageAuthor } from './MessageAuthor'
import { TimeDiff } from '../TimeDiff'
import { useNavigate } from 'react-router-dom'
import { renderUriTemplate } from '@concrnt/client'
import { useClient } from '../../contexts/Client'
import { MessageFooter } from './Footer'
import { AutoSummary } from '../AutoSummary'
import { MediaGallery } from '../MediaGallery/main'
import { CollapsibleBody } from './CollapsibleBody'
import { TranslatableBody } from './TranslatableBody'
import { RenderedBody } from './RenderedBody'
import { MessageTranslationProvider } from '../../contexts/MessageTranslation'
import { RenderedBodyProvider } from '../../contexts/RenderedBody'

export const MediaMessage = (props: MessageProps<MediaMessageSchema>) => {
    const navigate = useNavigate()
    const { client } = useClient()

    const message = props.message

    return (
        <MessageLayout
            message={message}
            detail={props.detail}
            onClick={
                props.disableFooterAndLink
                    ? undefined
                    : () => {
                          navigate(postPath(message.uri, message.authorUser?.alias))
                      }
            }
            left={
                <div
                    onClick={(e) => {
                        e.stopPropagation()
                        if (props.disableFooterAndLink) return
                        navigate(profilePath(message.author, message.authorProfileName, message.authorUser?.alias))
                    }}
                >
                    <Avatar
                        ccid={message.author}
                        src={message.authorProfile?.avatar}
                        style={{ width: '48px', height: '48px' }}
                        badge={
                            // profileOverrideでアイコンが差し替えられた代理投稿(discord-bridge等)は、
                            // 差し替え前のアイコン(サービスアカウント自身)を右下に添えて出どころを示す
                            message.authorOriginalProfile && (
                                <Avatar
                                    ccid={message.author}
                                    src={message.authorOriginalProfile.avatar}
                                    style={{ width: '18px', height: '18px' }}
                                />
                            )
                        }
                        badgeColor={CssVar.contentBackground}
                        badgeSize={22}
                    />
                </div>
            }
            headerLeft={<MessageAuthor message={message} />}
            headerRight={<TimeDiff date={message.createdAt} />}
        >
            <RenderedBodyProvider>
                <MessageTranslationProvider enabled={Boolean(message.value.body)}>
                    {message.value.body && (
                        <CollapsibleBody forceExpanded={props.forceExpanded}>
                            <AutoSummary>
                                <TranslatableBody>
                                    <RenderedBody>
                                        <CfmRenderer
                                            messagebody={message.value.body}
                                            emojiDict={message.value.emojis ?? {}}
                                        />
                                    </RenderedBody>
                                </TranslatableBody>
                            </AutoSummary>
                        </CollapsibleBody>
                    )}

                    <MediaGallery medias={message.value.medias ?? []} messageURI={message.uri} />
                    {(message.value.medias ?? [])
                        .filter((m) => !m.flag && (m.mediaType.startsWith('image') || m.mediaType.startsWith('video')))
                        .map((m) => {
                            // ゲスト表示ではMediaProxyProviderが無くccfs://のままなので、クローラー向けにresolveエンドポイントへ変換する
                            let src = m.mediaURL
                            if (src.startsWith('ccfs://')) {
                                src =
                                    client.server && 'net.concrnt.core.resolve' in client.server.endpoints
                                        ? `https://${client.api.defaultHost}${renderUriTemplate(client.server, 'net.concrnt.core.resolve', { uri: src })}`
                                        : `https://${client.api.defaultHost}/api/v2/resolve?uri=${encodeURIComponent(src)}`
                            }
                            return (
                                <meta
                                    key={m.mediaURL}
                                    itemProp={m.mediaType.startsWith('video') ? 'video' : 'image'}
                                    content={src}
                                />
                            )
                        })}
                    {!props.disableFooterAndLink && <MessageFooter message={message} rerouted={props.rerouted} />}
                </MessageTranslationProvider>
            </RenderedBodyProvider>
        </MessageLayout>
    )
}
