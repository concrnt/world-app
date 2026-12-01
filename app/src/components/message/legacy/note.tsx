import { useStack } from '../../../layouts/Stack'
import type { MessageProps } from '../types'

import { ProfileView } from '../../../views/Profile'
import { PostView } from '../../../views/Post'

import { Avatar } from '@concrnt/ui'
import { CfmRenderer } from '../../CfmRenderer'
import { MessageLayout } from '../MessageLayout'
import { CollapsibleBody } from '../CollapsibleBody'

export const LegacyNoteMessage = (props: MessageProps<any>) => {
    const { push } = useStack()

    const message = props.message
    const legacyMessage = JSON.parse(message.value.body)

    return (
        <MessageLayout
            detail={props.detail}
            onClick={() => {
                // 静的タイムラインの同梱コンテンツはuriを持たない(開く先がない)
                if (!message.uri) return
                push(<PostView uri={message.uri} />)
            }}
            left={
                <div
                    onClick={(e) => {
                        e.stopPropagation()
                        push(<ProfileView ccid={message.author} profileName={message.authorProfileName ?? undefined} />)
                    }}
                >
                    <Avatar ccid={message.author} />
                </div>
            }
            headerLeft={
                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: '8px'
                    }}
                >
                    <div
                        style={{
                            fontWeight: 'bold'
                        }}
                    >
                        {message.author.slice(0, 16)}...
                    </div>
                    <div style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                        {new Date(message.createdAt).toLocaleString()}
                    </div>
                </div>
            }
        >
            <CollapsibleBody forceExpanded={props.forceExpanded}>
                <CfmRenderer messagebody={legacyMessage.body} emojiDict={{}} />
            </CollapsibleBody>
            {/*
            <pre>
                {JSON.stringify(message, null, 2)}
            </pre>
            */}
        </MessageLayout>
    )
}
