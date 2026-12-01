import { useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Avatar, Text } from '@concrnt/ui'
import { CfmRenderer } from '../CfmRenderer'
import { MdMoreHoriz, MdOutlineAddReaction, MdOutlineTag, MdRepeat, MdReply, MdStarOutline } from 'react-icons/md'
import { MessageLayout } from '../message/MessageLayout'
import { humanReadableTimeDiff } from '../../utils/humanReadableTimeDiff'
import { useIsMobile } from '../../hooks/useIsMobile'

interface Props {
    dummyId: string
    username: string
    body: string
    avatarURL?: string
    timestamp?: ReactNode
    hideActions?: boolean
    // 投稿先タイムラインの表示名。実際の投稿と同じくアクションの右に並べる
    timelines?: string[]
    style?: CSSProperties
}

// APIを叩かないダミー投稿ビュー。welcomeページの装飾・デモタイムライン専用
export const DummyMessage = (props: Props) => {
    const [now] = useState(() => new Date())
    const isMobile = useIsMobile()
    const avatarSize = isMobile ? '38px' : '48px'

    return (
        <div style={props.style}>
            <MessageLayout
                left={
                    <Avatar
                        ccid={props.dummyId}
                        src={props.avatarURL}
                        style={{ width: avatarSize, height: avatarSize }}
                    />
                }
                headerLeft={
                    <Text
                        style={{
                            fontWeight: 700,
                            fontSize: isMobile ? '0.9rem' : '0.95rem',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                        }}
                    >
                        {props.username}
                    </Text>
                }
                headerRight={
                    props.timestamp ?? (
                        <Text variant="caption" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                            {humanReadableTimeDiff(now)}
                        </Text>
                    )
                }
            >
                <CfmRenderer messagebody={props.body} emojiDict={{}} />
                {!props.hideActions && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div
                            style={{
                                flex: 1,
                                display: 'flex',
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                maxWidth: '400px',
                                opacity: 0.4,
                                pointerEvents: 'none'
                            }}
                        >
                            <MdReply size={18} />
                            <MdRepeat size={18} />
                            <MdStarOutline size={18} />
                            <MdOutlineAddReaction size={18} />
                            <MdMoreHoriz size={18} />
                        </div>
                        {props.timelines?.map((name) => (
                            <span
                                key={name}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '1px', flexShrink: 0 }}
                            >
                                <MdOutlineTag size={16} />
                                <Text style={{ whiteSpace: 'nowrap', fontSize: '0.75rem' }}>{name}</Text>
                            </span>
                        ))}
                    </div>
                )}
            </MessageLayout>
        </div>
    )
}
