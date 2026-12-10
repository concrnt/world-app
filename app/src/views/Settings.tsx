import { Button, View, List, ListItem } from '@concrnt/ui'
import { useClient } from '../contexts/Client'
import { Confirm } from '../components/Confirm'
import { Header } from '../ui/Header'
import { usePreference, useResetPreference } from '../contexts/Preference'
import { CssVar } from '../types/Theme'
import { useStack } from '../layouts/Stack'
import { IDView } from './ID'
import { DevView } from './Dev'
import { DisplaySettingsView } from './DisplaySettings'
import { IntegrationSettingsView } from './IntegrationSettings'
import { NotificationSettingsView } from './NotificationSettings'
import { MediaSettingsView } from './MediaSettings'
import { ListsView } from './Lists'
import { MutedUsersView } from './MutedUsers'
import { InvitationSettingsView } from './InvitationSettings'
import { OtherSettingsView } from './OtherSettings'
import {
    MdBadge,
    MdChevronRight,
    MdDisplaySettings,
    MdGroupAdd,
    MdHub,
    MdList,
    MdMoreHoriz,
    MdVolumeOff,
    MdNotifications,
    MdPermMedia,
    MdTerminal
} from 'react-icons/md'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

export const SettingsView = () => {
    const { t } = useTranslation('', { keyPrefix: 'views.settings' })
    const { client, logout } = useClient()

    const reset = useResetPreference()
    const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false)
    const stack = useStack()
    const [developerMode] = usePreference('developerMode')

    const activitypubEnabled = 'net.concrnt.activitypub.settings' in (client.server?.endpoints ?? {})
    const blueskyEnabled = 'world.concrnt.atproto.info' in (client.server?.endpoints ?? {})
    const integrationsEnabled = activitypubEnabled || blueskyEnabled
    const mediaEnabled = 'net.concrnt.storage.list' in (client.server?.endpoints ?? {})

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
                    gap: CssVar.space(1),
                    padding: CssVar.space(4)
                }}
            >
                <List disablePadding>
                    <ListItem
                        startIcon={<MdBadge size={24} />}
                        endIcon={<MdChevronRight size={24} />}
                        onClick={() => stack.push(<IDView />)}
                    >
                        {t('id')}
                    </ListItem>
                    <ListItem
                        startIcon={<MdNotifications size={24} />}
                        endIcon={<MdChevronRight size={24} />}
                        onClick={() => stack.push(<NotificationSettingsView />)}
                    >
                        {t('notifications')}
                    </ListItem>
                    <ListItem
                        startIcon={<MdList size={24} />}
                        endIcon={<MdChevronRight size={24} />}
                        onClick={() => stack.push(<ListsView />)}
                    >
                        {t('lists')}
                    </ListItem>
                    <ListItem
                        startIcon={<MdVolumeOff size={24} />}
                        endIcon={<MdChevronRight size={24} />}
                        onClick={() => stack.push(<MutedUsersView />)}
                    >
                        {t('mutedUsers')}
                    </ListItem>
                    <ListItem
                        startIcon={<MdGroupAdd size={24} />}
                        endIcon={<MdChevronRight size={24} />}
                        onClick={() => stack.push(<InvitationSettingsView />)}
                    >
                        {t('invitation')}
                    </ListItem>
                    <ListItem
                        startIcon={<MdDisplaySettings size={24} />}
                        endIcon={<MdChevronRight size={24} />}
                        onClick={() => stack.push(<DisplaySettingsView />)}
                    >
                        {t('display')}
                    </ListItem>
                    {mediaEnabled && (
                        <ListItem
                            startIcon={<MdPermMedia size={24} />}
                            endIcon={<MdChevronRight size={24} />}
                            onClick={() => stack.push(<MediaSettingsView />)}
                        >
                            {t('media')}
                        </ListItem>
                    )}
                    {integrationsEnabled && (
                        <ListItem
                            startIcon={<MdHub size={24} />}
                            endIcon={<MdChevronRight size={24} />}
                            onClick={() => stack.push(<IntegrationSettingsView />)}
                        >
                            {t('integrations')}
                        </ListItem>
                    )}
                    {developerMode && (
                        <ListItem
                            startIcon={<MdTerminal size={24} />}
                            endIcon={<MdChevronRight size={24} />}
                            onClick={() => stack.push(<DevView />)}
                        >
                            {t('devTools')}
                        </ListItem>
                    )}
                    <ListItem
                        startIcon={<MdMoreHoriz size={24} />}
                        endIcon={<MdChevronRight size={24} />}
                        onClick={() => stack.push(<OtherSettingsView />)}
                    >
                        {t('other')}
                    </ListItem>
                </List>

                <Button
                    variant="text"
                    style={{ color: '#ff7676', fontSize: '0.9rem', alignSelf: 'flex-start' }}
                    onClick={() => setLogoutConfirmOpen(true)}
                >
                    {t('logout')}
                </Button>
                <Confirm
                    open={logoutConfirmOpen}
                    onClose={() => setLogoutConfirmOpen(false)}
                    title={t('logoutConfirmTitle')}
                    confirmText={t('logout')}
                    cancelText={t('cancel')}
                    onConfirm={() => {
                        void logout()
                        reset()
                    }}
                />
            </div>
        </View>
    )
}
