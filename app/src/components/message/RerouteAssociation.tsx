import { useTranslation } from 'react-i18next'
import type { MessageProps } from './types'
import type { RerouteAssociationSchema } from '@concrnt/worldlib'
import { Schemas } from '@concrnt/worldlib'
import { ActivitypubNoteCard } from './ActivitypubNoteCard'
import { BlueskyRecordCard } from './BlueskyRecordCard'
import { Avatar } from '@concrnt/ui'
import { CfmRenderer } from '../CfmRenderer'
import { useStack } from '../../layouts/Stack'
import { PostView } from '../../views/Post'
import { ProfileView } from '../../views/Profile'
import { ApView } from '../../views/ApView'
import { BskyView } from '../../views/BskyView'
import { MdRepeat } from 'react-icons/md'
import { MessageLayout } from './MessageLayout'

export const RerouteAssociation = (props: MessageProps<RerouteAssociationSchema>) => {
    const { t } = useTranslation('', { keyPrefix: 'components.rerouteAssociation' })
    const { push } = useStack()
    const message = props.message

    // アソシエーションのターゲット（リルートされた元の投稿）
    const targetMessage = message.associationTarget

    // リルートしたユーザー
    const rerouteAuthor = message.authorUser

    // リルートメッセージのURI（valueから取得）
    const rerouteMessageURI = message.value.targetURI

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                cursor: 'pointer'
            }}
            onClick={() => {
                if (rerouteMessageURI) {
                    push(<PostView uri={rerouteMessageURI} />)
                }
            }}
        >
            {/* 上部: リルートしたユーザーの情報 */}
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
                <div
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
                        } else if (rerouteAuthor) {
                            push(
                                <ProfileView
                                    ccid={rerouteAuthor.ccid}
                                    profileName={message.authorProfileName ?? undefined}
                                />
                            )
                        }
                    }}
                    style={{ display: 'flex', cursor: 'pointer' }}
                >
                    <Avatar
                        ccid={message.author}
                        src={message.authorProfile?.avatar}
                        style={{ width: '16px', height: '16px' }}
                    />
                </div>
                <MdRepeat size={14} />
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
                        } else if (rerouteAuthor) {
                            push(
                                <ProfileView
                                    ccid={rerouteAuthor.ccid}
                                    profileName={message.authorProfileName ?? undefined}
                                />
                            )
                        }
                    }}
                    style={{ cursor: 'pointer' }}
                >
                    {t('userRerouted', { name: message.authorProfile?.username ?? '' })}
                </span>
            </div>

            {/* 下部: 元の投稿 */}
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
                        <CfmRenderer messagebody={targetMessage.value.body} emojiDict={{}} />
                    </MessageLayout>
                )}

            {/* ローディング */}
            {!targetMessage && (
                <div style={{ paddingLeft: '48px', opacity: 0.5, fontSize: '12px' }}>{t('loading')}</div>
            )}
        </div>
    )
}
