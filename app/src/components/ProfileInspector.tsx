import { Codeblock, Text } from '@concrnt/ui'
import type { SignedDocument } from '@concrnt/client'
import { semantics, type User } from '@concrnt/worldlib'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useClient } from '../contexts/Client'

interface Props {
    user: User
    profileName: string
}

export const ProfileInspector = (props: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'components.profileInspector' })
    const { client } = useClient()
    const [signedDocument, setSignedDocument] = useState<SignedDocument | null>(null)
    const [error, setError] = useState<string | null>(null)

    const uri = semantics.profile(props.user.ccid, props.profileName)

    useEffect(() => {
        let cancelled = false
        // oxlint-disable-next-line react/set-state-in-effect -- 対象が変わったら前の結果を消してから取り直す
        setSignedDocument(null)
        setError(null)
        client.api
            .getResource<SignedDocument>(uri, props.user.domain)
            .then((sd) => {
                if (!cancelled) setSignedDocument(sd)
            })
            .catch((e) => {
                if (!cancelled) setError(String(e))
            })
        return () => {
            cancelled = true
        }
    }, [client, uri, props.user.domain])

    return (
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
            <div>
                <Text variant="h5">CCID</Text>
                <Text style={{ wordBreak: 'break-all' }}>{props.user.ccid}</Text>
            </div>
            <div>
                <Text variant="h5">{t('domain')}</Text>
                <Text style={{ wordBreak: 'break-all' }}>{props.user.domain}</Text>
            </div>
            <div>
                <Text variant="h5">Document</Text>
                <Text variant="caption" style={{ wordBreak: 'break-all' }}>
                    {uri}
                </Text>
                {error && <Text style={{ color: 'red' }}>{t('loadFailed', { error })}</Text>}
                {!signedDocument && !error && <Text>Loading...</Text>}
                {signedDocument && (
                    <Codeblock language="json">
                        {JSON.stringify({ ...signedDocument, document: JSON.parse(signedDocument.document) }, null, 2)}
                    </Codeblock>
                )}
            </div>
        </div>
    )
}
