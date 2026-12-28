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
import { NotificationSettingsView } from './NotificationSettings'
import { MediaSettingsView } from './MediaSettings'
import { MuteBlockView } from './MuteBlock'
import { InvitationSettingsView } from './InvitationSettings'
import { OtherSettingsView } from './OtherSettings'
import {
    MdBadge,
    MdChevronRight,
    MdDisplaySettings,
    MdGroupAdd,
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
                        startIcon={<MdDisplaySettings size={24} />}
                        endIcon={<MdChevronRight size={24} />}
                        onClick={() => stack.push(<DisplaySettingsView />)}
                    >
                        {t('display')}
                    </ListItem>
                    <ListItem
                        startIcon={<MdNotifications size={24} />}
                        endIcon={<MdChevronRight size={24} />}
                        onClick={() => stack.push(<NotificationSettingsView />)}
                    >
                        {t('notifications')}
                    </ListItem>
                    <ListItem
                        startIcon={<MdVolumeOff size={24} />}
                        endIcon={<MdChevronRight size={24} />}
                        onClick={() => stack.push(<MuteBlockView />)}
                    >
                        {t('muteBlock')}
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
                    <ListItem
                        startIcon={<MdGroupAdd size={24} />}
                        endIcon={<MdChevronRight size={24} />}
                        onClick={() => stack.push(<InvitationSettingsView />)}
                    >
                        {t('invitation')}
                    </ListItem>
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
                    style={{ color: CssVar.uiError, fontSize: '0.9rem', alignSelf: 'flex-start' }}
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
