import { Fragment, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { version } from '~build/package'
import { useTranslation } from 'react-i18next'
import { View, Text, List, ListItem } from '@concrnt/ui'
import { MdCheck } from 'react-icons/md'
import { Header } from '../ui/Header'
import { CssVar } from '../types/Theme'
import { useOta } from '../contexts/Ota'

export const OtaView = () => {
    const { t } = useTranslation('', { keyPrefix: 'views.ota' })

    const [error, setError] = useState('')
    const [ota, setOta] = useState<{
        channel: 'release' | 'beta'
        pinned: string | null
        bundledVersion: string
        version: string | null
        bad: string | null
        downloading: string | null
    }>()
    const [otaVersions, setOtaVersions] = useState<Record<string, { version: string; date: string }[]>>({})
    useEffect(() => {
        const refresh = () => void invoke<typeof ota>('plugin:ota|get_status').then(setOta)
        refresh()
        const timer = setInterval(refresh, 1000)
        return () => clearInterval(timer)
    }, [])
    const { updateOnMeteredNetwork } = useOta()
    useEffect(() => {
        const check = async () => {
            if (!updateOnMeteredNetwork && (await invoke<boolean>('plugin:network|is_metered'))) return
            await invoke('plugin:ota|check')
        }
        void check().catch((e) => setError(String(e)))
    }, [updateOnMeteredNetwork])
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
                                {otaVersions[channel]?.map(({ version: listed, date }) => (
                                    <ListItem
                                        key={listed}
                                        endIcon={
                                            ota.channel === channel && ota.pinned === listed && <MdCheck size={24} />
                                        }
                                        onClick={() => updateOta('plugin:ota|set_pinned', { channel, version: listed })}
                                    >
                                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                                            <div
                                                style={{ display: 'flex', alignItems: 'center', gap: CssVar.space(1) }}
                                            >
                                                {listed}
                                                {(listed === version ||
                                                    listed === ota.downloading ||
                                                    listed === ota.version) && (
                                                    <span
                                                        style={{
                                                            fontSize: '0.75rem',
                                                            padding: `0 ${CssVar.space(1)}`,
                                                            borderRadius: '16px',
                                                            backgroundColor: `rgb(from ${CssVar.contentText} r g b / 0.1)`
                                                        }}
                                                    >
                                                        {t(
                                                            listed === version
                                                                ? 'current'
                                                                : listed === ota.downloading
                                                                  ? 'downloading'
                                                                  : 'ready'
                                                        )}
                                                    </span>
                                                )}
                                            </div>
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
