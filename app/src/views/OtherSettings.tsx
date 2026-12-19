import { View, Text, List, ListItem, Switch } from '@concrnt/ui'
import { MdCached, MdChevronRight, MdHub, MdInfoOutline } from 'react-icons/md'
import { Fragment, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useTranslation } from 'react-i18next'
import { CssVar } from '../types/Theme'
import { Header } from '../ui/Header'
import { useClient } from '../contexts/Client'
import { useStack } from '../layouts/Stack'
import { IntegrationSettingsView } from './IntegrationSettings'
import { OtaView } from './Ota'
import { getResourceCache } from '../lib/cache'
import { usePreference } from '../contexts/Preference'
import { useOta } from '../contexts/Ota'
import buildTime from '~build/time'
import { branch, sha } from '~build/git'
import { version } from '~build/package'

const branchName = branch || window.location.host.split('.')[0]
const appInfoRows = [
    ['version', version],
    ['buildTime', buildTime.toLocaleString()],
    ['branch', branchName],
    ['commit', sha]
]

export const OtherSettingsView = () => {
    const { t } = useTranslation('', { keyPrefix: 'views.otherSettings' })
    const { client } = useClient()
    const stack = useStack()
    const activitypubEnabled = 'net.concrnt.activitypub.settings' in (client.server?.endpoints ?? {})
    const blueskyEnabled = 'world.concrnt.atproto.info' in (client.server?.endpoints ?? {})
    const integrationsEnabled = activitypubEnabled || blueskyEnabled

    const [developerMode, setDeveloperMode] = usePreference('developerMode')
    const { updateOnMeteredNetwork, setUpdateOnMeteredNetwork } = useOta()
    const [, setAppInfoTapCount] = useState(0)

    const [ota, setOta] = useState<{
        enabled: boolean
        channel: 'release' | 'beta'
        pinned: string | null
        version: string | null
        checkedAt: number | null
        downloading: string | null
        checkError: string | null
    }>()
    useEffect(() => {
        void invoke<typeof ota>('plugin:ota|get_status').then(setOta)
    }, [])
    const otaDownloading = ota?.downloading
    useEffect(() => {
        if (!otaDownloading) return
        const timer = setInterval(() => {
            void invoke<typeof ota>('plugin:ota|get_status').then(setOta)
        }, 1000)
        return () => clearInterval(timer)
    }, [otaDownloading])

    const handleAppInfoClick = () => {
        if (developerMode) return

        setAppInfoTapCount((count) => {
            const nextCount = count + 1
            if (nextCount >= 7) {
                setDeveloperMode(true)
                return 0
            }
            return nextCount
        })
    }

    return (
        <View>
            <Header>{t('title')}</Header>
            <div
                style={{
                    flex: 1,
                    overflowY: 'auto',
                    touchAction: 'pan-y',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: CssVar.space(3),
                    padding: CssVar.space(4)
                }}
            >
                <List>
                    {integrationsEnabled && (
                        <ListItem
                            startIcon={<MdHub size={24} />}
                            endIcon={<MdChevronRight size={24} />}
                            onClick={() => stack.push(<IntegrationSettingsView />)}
                        >
                            {t('integrations')}
                        </ListItem>
                    )}
                    <ListItem
                        startIcon={<MdCached size={24} />}
                        onClick={async () => {
                            await getResourceCache(client.ccid).clear()
                            window.location.reload()
                        }}
                    >
                        {t('clearCache')}
                    </ListItem>
                    <ListItem
                        secondaryAction={
                            <Switch checked={updateOnMeteredNetwork} onChange={setUpdateOnMeteredNetwork} />
                        }
                    >
                        {t('updateOnMeteredNetwork')}
                    </ListItem>
                </List>

                <div
                    onClick={handleAppInfoClick}
                    style={{
                        border: `1px solid ${CssVar.divider}`,
                        borderRadius: 8,
                        padding: CssVar.space(1.5),
                        display: 'flex',
                        flexDirection: 'column',
                        gap: CssVar.space(0.75),
                        opacity: 0.78,
                        userSelect: 'none'
                    }}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text variant="caption" style={{ margin: 0, fontWeight: 700 }}>
                            {t('appInfo.title')}
                        </Text>
                        {developerMode && <MdInfoOutline size={20} onClick={() => stack.push(<OtaView />)} />}
                    </div>
                    <dl
                        style={{
                            margin: 0,
                            display: 'grid',
                            gridTemplateColumns: 'max-content minmax(0, 1fr)',
                            gap: `${CssVar.space(0.25)} ${CssVar.space(1)}`,
                            fontSize: '0.75rem',
                            lineHeight: 1.45
                        }}
                    >
                        {appInfoRows.map(([label, value]) => (
                            <Fragment key={label}>
                                <dt style={{ margin: 0 }}>{t(`appInfo.${label}`)}</dt>
                                <dd style={{ margin: 0, minWidth: 0, wordBreak: 'break-all' }}>{value}</dd>
                            </Fragment>
                        ))}
                        {ota?.enabled && (
                            <>
                                <dt style={{ margin: 0 }}>{t('appInfo.otaChannel')}</dt>
                                <dd style={{ margin: 0, minWidth: 0, wordBreak: 'break-all' }}>{ota.channel}</dd>
                                <dt style={{ margin: 0 }}>{t('appInfo.otaCheckedAt')}</dt>
                                <dd style={{ margin: 0, minWidth: 0, wordBreak: 'break-all' }}>
                                    {ota.checkedAt ? new Date(ota.checkedAt).toLocaleString() : '-'}
                                </dd>
                                <dt style={{ margin: 0 }}>{t('appInfo.otaStatus')}</dt>
                                <dd style={{ margin: 0, minWidth: 0, wordBreak: 'break-all' }}>
                                    {ota.downloading
                                        ? t('appInfo.otaDownloading', { version: ota.downloading })
                                        : ota.version && ota.version !== version
                                          ? t('appInfo.otaReady', { version: ota.version })
                                          : ota.checkError
                                            ? t('appInfo.otaCheckFailed', { error: ota.checkError })
                                            : ota.pinned
                                              ? t('appInfo.otaPinned', { version: ota.pinned })
                                              : t('appInfo.otaUpToDate')}
                                </dd>
                            </>
                        )}
                    </dl>
                </div>
            </div>
        </View>
    )
}
