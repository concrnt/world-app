import { useTranslation } from 'react-i18next'
import type { MessageProps } from './types'
import type { ReactionAssociationSchema } from '@concrnt/worldlib'
import { Schemas } from '@concrnt/worldlib'
import { ActivitypubNoteCard } from './ActivitypubNoteCard'
import { BlueskyRecordCard } from './BlueskyRecordCard'
import { CCImage, Avatar } from '@concrnt/ui'
import { CfmRenderer } from '../CfmRenderer'
import { useStack } from '../../layouts/Stack'
import { PostView } from '../../views/Post'
import { ProfileView } from '../../views/Profile'
import { ApView } from '../../views/ApView'
import { BskyView } from '../../views/BskyView'
import { MdEmojiEmotions } from 'react-icons/md'
import { MessageLayout } from './MessageLayout'

export const ReactionAssociation = (props: MessageProps<ReactionAssociationSchema>) => {
    const { t } = useTranslation('', { keyPrefix: 'components.reactionAssociation' })
    const { push } = useStack()
    const message = props.message

    const targetMessage = message.associationTarget
    const reactionAuthor = message.authorUser
    const reaction = message.value

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                cursor: 'pointer'
            }}
            onClick={() => {
                if (targetMessage) {
                    push(<PostView uri={targetMessage.uri} />)
                }
            }}
        >
            <div
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '12px',
                    opacity: 0.7,
                    paddingLeft: '48px'
                }}
            >
                <Avatar
                    ccid={message.author}
                    src={message.authorProfile?.avatar}
                    style={{ width: '16px', height: '16px' }}
                />
                {reaction?.imageUrl ? (
                    <CCImage
                        src={reaction.imageUrl}
                        maxHeight={128}
                        alt={reaction.shortcode ?? ''}
                        style={{
                            height: '16px',
                            flexShrink: 0
                        }}
                    />
                ) : (
                    <MdEmojiEmotions size={14} />
                )}
                <span
                    onClick={(e) => {
                        e.stopPropagation()
                        const link = message.value?.profileOverride?.link
                        if (link) {
                            // ブリッジ経由(AP/Bluesky)のauthorはサービスアカウントなので、元ユーザーのプロフィールへ
                            push(
                                link.startsWith('https://bsky.app/profile/') ? (
                                    <BskyView uri={link.slice('https://bsky.app/profile/'.length)} />
                                ) : (
                                    <ApView uri={link} />
                                )
                            )
                        } else if (reactionAuthor) {
                            push(
                                <ProfileView
                                    ccid={reactionAuthor.ccid}
                                    profileName={message.authorProfileName ?? undefined}
                                />
                            )
                        }
                    }}
                    style={{ cursor: 'pointer' }}
                >
                    {t('userReacted', { name: message.authorProfile?.username ?? '' })}
                </span>
            </div>

            {targetMessage && targetMessage.schema === Schemas.apNote && (
                <ActivitypubNoteCard
                    noteURL={targetMessage.value.noteURL}
                    actorURL={targetMessage.value.actorURL}
                    onClick={() => {
                        push(<PostView uri={targetMessage.uri} />)
                    }}
                />
            )}
            {targetMessage && targetMessage.schema === Schemas.atprotoRecord && (
                <BlueskyRecordCard
                    atUri={targetMessage.value.atUri}
                    onClick={() => {
                        push(<PostView uri={targetMessage.uri} />)
                    }}
                />
            )}
            {targetMessage &&
                targetMessage.schema !== Schemas.apNote &&
                targetMessage.schema !== Schemas.atprotoRecord && (
                    <MessageLayout
                        onClick={() => {
                            push(<PostView uri={targetMessage.uri} />)
                        }}
                        left={
                            <div
                                onClick={(e) => {
                                    e.stopPropagation()
                                    push(
                                        <ProfileView
                                            ccid={targetMessage.author}
                                            profileName={targetMessage.authorProfileName ?? undefined}
                                        />
                                    )
                                }}
                            >
                                <Avatar ccid={targetMessage.author} src={targetMessage.authorProfile?.avatar} />
                            </div>
                        }
                        headerLeft={<div style={{ fontWeight: 'bold' }}>{targetMessage.authorProfile?.username}</div>}
                    >
                        <CfmRenderer
                            messagebody={targetMessage.value.body}
                            emojiDict={targetMessage.value.emojis ?? {}}
                        />
                    </MessageLayout>
                )}

            {!targetMessage && (
                <div style={{ paddingLeft: '48px', opacity: 0.5, fontSize: '12px' }}>{t('loading')}</div>
            )}
        </div>
    )
}
