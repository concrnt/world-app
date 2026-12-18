import { Fragment, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { version } from '~build/package'
import { useTranslation } from 'react-i18next'
import { Button, TextField, View, Text, Divider, List, ListItem, Switch } from '@concrnt/ui'
import { Header } from '../ui/Header'
import { CssVar } from '../types/Theme'
import { useClient } from '../contexts/Client'
import { UserPicker } from '../components/UserPicker'
import { useStack } from '../layouts/Stack'
import { StoreMockExplorerView, StoreMockHomeView, StoreMockIDView } from './StoreMocks'
import { InventoryView } from './Inventory'
import { MdBadge, MdCheck, MdChevronRight, MdExplore, MdHome, MdInventory2 } from 'react-icons/md'
import { usePreference } from '../contexts/Preference'
import { realtimeDiagnostics } from '@concrnt/client'

export const DevView = () => {
    const { t } = useTranslation('', { keyPrefix: 'views.dev' })
    const { client } = useClient()
    const stack = useStack()
    const [developerMode, setDeveloperMode] = usePreference('developerMode')
    const [showMessageURI, setShowMessageURI] = usePreference('showMessageURI')

    const [uriDraft, setURIDraft] = useState('')
    const [result, setResult] = useState<string>('')

    const [selected, setSelected] = useState<string[]>([])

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
                .catch((e) => setResult(String(e)))
        }
    }, [otaEnabled])
    const updateOta = (cmd: string, args: Record<string, unknown>) => {
        void invoke(cmd, args)
            .catch((e) => setResult(String(e)))
            .then(() => invoke<typeof ota>('plugin:ota|get_status'))
            .then(setOta)
    }

    return (
        <View>
            <Header>Devtools</Header>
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
                    <ListItem secondaryAction={<Switch checked={developerMode} onChange={setDeveloperMode} />}>
                        {t('developerMode')}
                    </ListItem>
                    <ListItem secondaryAction={<Switch checked={showMessageURI} onChange={setShowMessageURI} />}>
                        {t('showMessageURI')}
                    </ListItem>
                    <ListItem
                        secondaryAction={
                            <Switch
                                checked={ota?.enabled ?? false}
                                onChange={(enabled) => updateOta('plugin:ota|set_enabled', { enabled })}
                            />
                        }
                    >
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                            {t('ota')}
                            {ota?.version && ota.version !== version && (
                                <Text variant="caption">{t('otaPending', { version: ota.version })}</Text>
                            )}
                            {ota?.bad && <Text variant="caption">{t('otaBad', { version: ota.bad })}</Text>}
                        </div>
                    </ListItem>
                    {ota?.enabled &&
                        (['release', 'beta'] as const).map((channel) => (
                            <Fragment key={channel}>
                                <ListItem
                                    endIcon={ota.channel === channel && ota.pinned === null && <MdCheck size={24} />}
                                    onClick={() => updateOta('plugin:ota|set_pinned', { channel, version: null })}
                                >
                                    {t(channel === 'release' ? 'otaAutoRelease' : 'otaAutoBeta')}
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
                    <ListItem
                        startIcon={<MdInventory2 size={24} />}
                        endIcon={<MdChevronRight size={24} />}
                        onClick={() => stack.push(<InventoryView />)}
                    >
                        {t('inventory')}
                    </ListItem>
                </List>

                <Divider />

                <UserPicker selected={selected} setSelected={setSelected} />

                <Divider />

                <Text variant="h3">Store Mock</Text>
                <Button startIcon={<MdHome />} onClick={() => stack.push(<StoreMockHomeView />)}>
                    {t('mockHome')}
                </Button>
                <Button startIcon={<MdExplore />} onClick={() => stack.push(<StoreMockExplorerView />)}>
                    {t('mockExplorer')}
                </Button>
                <Button startIcon={<MdBadge />} onClick={() => stack.push(<StoreMockIDView />)}>
                    {t('mockID')}
                </Button>

                <Divider />

                <Button
                    onClick={() => {
                        window.location.reload()
                    }}
                >
                    Reload
                </Button>

                <Divider />

                {/* 新着が止まった後でも経路のどこで途切れたか追えるよう、リアルタイム経路の状態と直近の異常を取り出す */}
                <Button
                    onClick={() => {
                        const diagnostics = JSON.stringify(realtimeDiagnostics(), null, 2)
                        setResult(diagnostics)
                        navigator.clipboard?.writeText(diagnostics).catch(() => {})
                    }}
                >
                    Copy realtime diagnostics
                </Button>

                <Divider />

                <Text variant="h3">Delete</Text>
                <TextField value={uriDraft} onChange={(e) => setURIDraft(e.target.value)} placeholder="URI to delete" />
                <Button
                    onClick={() => {
                        void client.api.delete(uriDraft).then((res) => {
                            setResult(JSON.stringify(res, null, 2))
                        })
                    }}
                >
                    Delete
                </Button>

                <pre>{result}</pre>
            </div>
        </View>
    )
}
