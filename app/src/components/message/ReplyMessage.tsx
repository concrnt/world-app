import { useStack } from '../../layouts/Stack'
import type { MessageProps } from './types'
import type { ReplyMessageSchema } from '@concrnt/worldlib'

import { ProfileView } from '../../views/Profile'
import { PostView } from '../../views/Post'

import { Avatar, CssVar } from '@concrnt/ui'
import { CfmRenderer } from '../CfmRenderer'

import { MessageLayout } from './MessageLayout'
import { MessageAuthor } from './MessageAuthor'
import { MessageContainer } from './main'
import { RenderError } from './RenderError'
import { ErrorBoundary } from 'react-error-boundary'
import { TimeDiff } from '../TimeDiff'
import { MessageFooter } from './Footer'
import { AutoSummary } from '../AutoSummary'
import { CCUserChip } from '../CCUserChip'
import { MdReply } from 'react-icons/md'
import { CollapsibleBody } from './CollapsibleBody'
import { TranslatableBody } from './TranslatableBody'
import { RenderedBody } from './RenderedBody'
import { MessageTranslationProvider } from '../../contexts/MessageTranslation'
import { RenderedBodyProvider } from '../../contexts/RenderedBody'

export const ReplyMessage = (props: MessageProps<ReplyMessageSchema>) => {
    const { push } = useStack()

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column'
            }}
        >
            <ErrorBoundary FallbackComponent={RenderError}>
                <MessageContainer
                    oneline
                    uri={props.message.value.targetURI}
                    hint={props.message.authorUser?.domain ?? props.message.hint}
                />
            </ErrorBoundary>
            <MessageLayout
                detail={props.detail}
                onClick={
                    props.disableFooterAndLink
                        ? undefined
                        : () => {
                              push(<PostView uri={props.message.uri} />)
                          }
                }
                left={
                    <div
                        onClick={(e) => {
                            e.stopPropagation()
                            if (props.disableFooterAndLink) return
                            push(
                                <ProfileView
                                    ccid={props.message.author}
                                    profileName={props.message.authorProfileName ?? undefined}
                                />
                            )
                        }}
                    >
                        <Avatar
                            ccid={props.message.author}
                            src={props.message.authorProfile?.avatar}
                            badge={
                                // profileOverrideでアイコンが差し替えられた代理投稿(discord-bridge等)は、
                                // 差し替え前のアイコン(サービスアカウント自身)を右下に添えて出どころを示す
                                props.message.authorOriginalProfile && (
                                    <Avatar
                                        ccid={props.message.author}
                                        src={props.message.authorOriginalProfile.avatar}
                                        style={{ width: '16px', height: '16px' }}
                                    />
                                )
                            }
                            badgeColor={CssVar.contentBackground}
                            badgeSize={20}
                        />
                    </div>
                }
                headerLeft={<MessageAuthor message={props.message} />}
                headerRight={<TimeDiff date={props.message.createdAt} />}
            >
                {props.message.value.replyToMessageAuthor && (
                    <CCUserChip iconOverride={<MdReply size={16} />} ccid={props.message.value.replyToMessageAuthor} />
                )}
                <RenderedBodyProvider>
                    <MessageTranslationProvider>
                        <CollapsibleBody forceExpanded={props.forceExpanded}>
                            <AutoSummary>
                                <TranslatableBody>
                                    <RenderedBody>
                                        <CfmRenderer
                                            messagebody={props.message.value.body}
                                            emojiDict={props.message.value.emojis ?? {}}
                                        />
                                    </RenderedBody>
                                </TranslatableBody>
                            </AutoSummary>
                        </CollapsibleBody>
                        {!props.disableFooterAndLink && (
                            <MessageFooter message={props.message} rerouted={props.rerouted} />
                        )}
                    </MessageTranslationProvider>
                </RenderedBodyProvider>
            </MessageLayout>
        </div>
    )
}
