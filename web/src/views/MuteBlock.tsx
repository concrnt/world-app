import { Text, Tabs, Tab } from '@concrnt/ui'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useClient } from '../contexts/Client'
import { usePreference } from '../contexts/Preference'
import { useSubscribe } from '../hooks/useSubscribe'
import { CssVar } from '../types/Theme'
import { Header } from '../components/Header'
import { View } from '../components/View'
import { CCUserChip } from '../components/CCUserChip'

export const MuteBlockView = () => {
    const { t } = useTranslation('', { keyPrefix: 'views.muteBlock' })
    const { client } = useClient()
    const [mutedUsers, setMutedUsers] = usePreference('mutedUsers')
    const [blocks] = useSubscribe(client.blocks)
    const [tab, setTab] = useState<'mute' | 'block'>('mute')

    return (
        <View>
            <Header>{t('title')}</Header>
            <Tabs>
                <Tab
                    selected={tab === 'mute'}
                    onClick={() => setTab('mute')}
                    groupId="mute-block"
                    style={{ color: CssVar.contentText, flex: 1 }}
                >
                    {t('mute')}
                </Tab>
                <Tab
                    selected={tab === 'block'}
                    onClick={() => setTab('block')}
                    groupId="mute-block"
                    style={{ color: CssVar.contentText, flex: 1 }}
                >
                    {t('block')}
                </Tab>
            </Tabs>
            <div
                style={{
                    flex: 1,
                    overflowY: 'auto',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignContent: 'flex-start',
                    gap: CssVar.space(2),
                    padding: CssVar.space(4)
                }}
            >
                {tab === 'mute' && (
                    <>
                        {mutedUsers.length === 0 && (
                            <Text style={{ color: CssVar.contentTextDim }}>{t('muteEmpty')}</Text>
                        )}
                        {mutedUsers.map((ccid) => (
                            <CCUserChip
                                key={ccid}
                                ccid={ccid}
                                avatar
                                onDelete={() => setMutedUsers(mutedUsers.filter((e) => e !== ccid))}
                            />
                        ))}
                    </>
                )}
                {tab === 'block' && (
                    <>
                        {blocks.length === 0 && <Text style={{ color: CssVar.contentTextDim }}>{t('blockEmpty')}</Text>}
                        {blocks.map((ccid) => (
                            <CCUserChip key={ccid} ccid={ccid} avatar onDelete={() => void client.unblock(ccid)} />
                        ))}
                    </>
                )}
            </div>
        </View>
    )
}
