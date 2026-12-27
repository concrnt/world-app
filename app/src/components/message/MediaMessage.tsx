import { useStack } from '../../layouts/Stack'
import type { MessageProps } from './types'
import type { MediaMessageSchema } from '@concrnt/worldlib'

import { ProfileView } from '../../views/Profile'
import { PostView } from '../../views/Post'

import { Avatar, CssVar } from '@concrnt/ui'
import { CfmRenderer } from '../CfmRenderer'

import { MessageLayout } from './MessageLayout'
import { MessageAuthor } from './MessageAuthor'
import { TimeDiff } from '../TimeDiff'
import { MessageFooter } from './Footer'
import { AutoSummary } from '../AutoSummary'
import { MediaGallery } from '../MediaGallery/main'
import { CollapsibleBody } from './CollapsibleBody'
import { TranslatableBody } from './TranslatableBody'
import { RenderedBody } from './RenderedBody'
import { MessageTranslationProvider } from '../../contexts/MessageTranslation'
import { RenderedBodyProvider } from '../../contexts/RenderedBody'

export const MediaMessage = (props: MessageProps<MediaMessageSchema>) => {
    const { push } = useStack()

    const message = props.message

    return (
        <MessageLayout
            detail={props.detail}
            onClick={
                props.disableFooterAndLink
                    ? undefined
                    : () => {
                          push(<PostView uri={message.uri} />)
                      }
            }
            left={
                <div
                    onClick={(e) => {
                        e.stopPropagation()
                        if (props.disableFooterAndLink) return
                        push(<ProfileView ccid={message.author} profileName={message.authorProfileName ?? undefined} />)
                    }}
                >
                    <Avatar
                        ccid={message.author}
                        src={message.authorProfile?.avatar}
                        badge={
                            // profileOverrideでアイコンが差し替えられた代理投稿(discord-bridge等)は、
                            // 差し替え前のアイコン(サービスアカウント自身)を右下に添えて出どころを示す
                            message.authorOriginalProfile && (
                                <Avatar
                                    ccid={message.author}
                                    src={message.authorOriginalProfile.avatar}
                                    style={{ width: '16px', height: '16px' }}
                                />
                            )
                        }
                        badgeColor={CssVar.contentBackground}
                        badgeSize={20}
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
                    {!props.disableFooterAndLink && <MessageFooter message={message} rerouted={props.rerouted} />}
                </MessageTranslationProvider>
            </RenderedBodyProvider>
        </MessageLayout>
    )
}
