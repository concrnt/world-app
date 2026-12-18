import type { SignedDocument } from '@concrnt/client'
import { Codeblock, CssVar, IconButton, Text } from '@concrnt/ui'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MdInfoOutline } from 'react-icons/md'
import { useClient } from '../../contexts/Client'
import { Drawer } from '../../ui/Drawer'

interface Props {
    message: string
    detail: string
    uri?: string
    hint?: string
}

// 表示エラーの1行メッセージ。文字サイズと同じ大きさのiボタンで、詳細(エラー内容)をドロワーから確認できる
export const ErrorNotice = (props: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'components.errorNotice' })
    const { client } = useClient()
    const [open, setOpen] = useState(false)
    const [resource, setResource] = useState<string | null>(null)

    useEffect(() => {
        if (!open || !props.uri) return
        client.api
            .getResource<SignedDocument | null>(props.uri, props.hint)
            .then((sd) => {
                setResource(JSON.stringify(sd && { ...sd, document: JSON.parse(sd.document) }, null, 2))
            })
            .catch((e) => {
                setResource(String(e))
            })
    }, [client, open, props.uri, props.hint])

    return (
        <div
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: CssVar.space(1)
            }}
        >
            <Text variant="caption">{props.message}</Text>
            <IconButton
                title={t('showDetails')}
                onClick={(e) => {
                    e.stopPropagation()
                    setOpen(true)
                }}
                style={{
                    fontSize: '0.875em',
                    width: '1em',
                    height: '1em',
                    padding: 0,
                    flexShrink: 0
                }}
            >
                <MdInfoOutline size="1em" />
            </IconButton>
            <Drawer open={open} onClose={() => setOpen(false)}>
                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '12px',
                        height: '100%',
                        overflowY: 'auto',
                        padding: '4px'
                    }}
                >
                    <Text variant="h1">{t('title')}</Text>
                    <Text>{props.message}</Text>
                    <pre
                        style={{
                            margin: 0,
                            fontSize: '12px',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-all'
                        }}
                    >
                        {props.detail}
                    </pre>
                    {props.uri && (
                        <div>
                            <Text variant="h5">Document</Text>
                            {resource === null ? (
                                <Text>Loading...</Text>
                            ) : (
                                <Codeblock language="json">{resource}</Codeblock>
                            )}
                        </div>
                    )}
                </div>
            </Drawer>
        </div>
    )
}
