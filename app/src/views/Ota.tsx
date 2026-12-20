import { Fragment, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { version } from '~build/package'
import { useTranslation } from 'react-i18next'
import { View, Text, List, ListItem } from '@concrnt/ui'
import { MdCheck } from 'react-icons/md'
import { Header } from '../ui/Header'
import { CssVar } from '../types/Theme'

export const OtaView = () => {
    const { t } = useTranslation('', { keyPrefix: 'views.ota' })

    const [error, setError] = useState('')
    const [ota, setOta] = useState<{
        channel: 'release' | 'beta'
        pinned: string | null
        bundledVersion: string
        version: string | null
        bad: string | null
    }>()
    const [otaVersions, setOtaVersions] = useState<Record<string, { version: string; date: string }[]>>({})
    useEffect(() => {
        void invoke<typeof ota>('plugin:ota|get_status').then(setOta)
    }, [])
    useEffect(() => {
        for (const channel of ['release', 'beta']) {
            void invoke<{ version: string; date: string }[]>('plugin:ota|list_versions', { channel })
                .then((versions) => setOtaVersions((prev) => ({ ...prev, [channel]: versions })))
                .catch((e) => setError(String(e)))
        }
    }, [])
    const updateOta = (cmd: string, args: Record<string, unknown>) => {
        void invoke(cmd, args)
            .catch((e) => setError(String(e)))
            .then(() => invoke<typeof ota>('plugin:ota|get_status'))
            .then(setOta)
    }

    return (
        <View>
            <Header>{t('title')}</Header>
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: CssVar.space(2),
                    padding: CssVar.space(2),
                    flex: 1,
                    overflowY: 'auto',
                    touchAction: 'pan-y'
                }}
            >
                <List>
                    {ota?.version && ota.version !== version && (
                        <ListItem>{t('pending', { version: ota.version })}</ListItem>
                    )}
                    {ota?.bad && <ListItem>{t('bad', { version: ota.bad })}</ListItem>}
                    {ota && (
                        <ListItem
                            endIcon={ota.pinned === ota.bundledVersion && <MdCheck size={24} />}
                            onClick={() =>
                                updateOta('plugin:ota|set_pinned', { channel: 'release', version: ota.bundledVersion })
                            }
                        >
                            {t('pinBundled', { version: ota.bundledVersion })}
                        </ListItem>
                    )}
                    {ota &&
                        (['release', 'beta'] as const).map((channel) => (
                            <Fragment key={channel}>
                                <ListItem
                                    endIcon={ota.channel === channel && ota.pinned === null && <MdCheck size={24} />}
                                    onClick={() => updateOta('plugin:ota|set_pinned', { channel, version: null })}
                                >
                                    {t(channel === 'release' ? 'autoRelease' : 'autoBeta')}
                                </ListItem>
                                {otaVersions[channel]?.map(({ version, date }) => (
                                    <ListItem
                                        key={version}
                                        endIcon={
                                            ota.channel === channel && ota.pinned === version && <MdCheck size={24} />
                                        }
                                        onClick={() => updateOta('plugin:ota|set_pinned', { channel, version })}
                                    >
                                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                                            {version}
                                            <Text variant="caption">{new Date(date).toLocaleString()}</Text>
                                        </div>
                                    </ListItem>
                                ))}
                            </Fragment>
                        ))}
                </List>

                <pre>{error}</pre>
            </div>
        </View>
    )
}
