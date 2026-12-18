import { Fragment, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { version } from '~build/package'
import { useTranslation } from 'react-i18next'
import { View, Text, List, ListItem, Switch } from '@concrnt/ui'
import { MdCheck } from 'react-icons/md'
import { Header } from '../ui/Header'
import { CssVar } from '../types/Theme'

export const OtaView = () => {
    const { t } = useTranslation('', { keyPrefix: 'views.ota' })

    const [error, setError] = useState('')
    const [ota, setOta] = useState<{
        enabled: boolean
        channel: 'release' | 'beta'
        pinned: string | null
        version: string | null
        bad: string | null
    }>()
    const [otaVersions, setOtaVersions] = useState<Record<string, { version: string; date: string }[]>>({})
    useEffect(() => {
        void invoke<typeof ota>('plugin:ota|get_status').then(setOta)
    }, [])
    const otaEnabled = ota?.enabled
    useEffect(() => {
        if (!otaEnabled) return
        for (const channel of ['release', 'beta']) {
            void invoke<{ version: string; date: string }[]>('plugin:ota|list_versions', { channel })
                .then((versions) => setOtaVersions((prev) => ({ ...prev, [channel]: versions })))
                .catch((e) => setError(String(e)))
        }
    }, [otaEnabled])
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
                    <ListItem
                        secondaryAction={
                            <Switch
                                checked={ota?.enabled ?? false}
                                onChange={(enabled) => updateOta('plugin:ota|set_enabled', { enabled })}
                            />
                        }
                    >
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                            {t('enable')}
                            {ota?.version && ota.version !== version && (
                                <Text variant="caption">{t('pending', { version: ota.version })}</Text>
                            )}
                            {ota?.bad && <Text variant="caption">{t('bad', { version: ota.bad })}</Text>}
                        </div>
                    </ListItem>
                    {ota?.enabled &&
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
