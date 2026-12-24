import { useTranslation } from 'react-i18next'
import { useClient } from '../contexts/Client'
import { useDomainStatus } from '../hooks/useDomainStatus'

import { Avatar, Badge, ListItem, Divider, Text, useTheme, List, Button } from '@concrnt/ui'
import { ExternalLink } from './ExternalLink'

import { MdHome } from 'react-icons/md'
import { MdExplore } from 'react-icons/md'
import { MdNotifications } from 'react-icons/md'
import { MdContacts } from 'react-icons/md'
import { MdSettings } from 'react-icons/md'
import { MdTravelExplore } from 'react-icons/md'
import { MdList } from 'react-icons/md'
import { MdCreate } from 'react-icons/md'

import { CssVar } from '../types/Theme'

import { SwitchAccountButton } from './SwitchAccountButton'
import { ConnectionStatus } from './ConnectionStatus'
import { ProfileName } from './ProfileName'
import { SidebarLists } from './SidebarLists'
import { useNavigate } from 'react-router-dom'
import { useComposer } from '../contexts/Composer'
import { useCommandPalette } from '../contexts/CommandPalette'
import { useNotificationCounter } from '../hooks/useNotificationCounter'
import { currentPostContext } from '../contexts/PostContext'
import { profilePath } from '@concrnt/worldlib'

export const Sidebar = () => {
    const { t } = useTranslation('', { keyPrefix: 'components.sidebar' })
    const theme = useTheme()
    const { client } = useClient()
    const homeStatus = useDomainStatus()
    const unreadCount = useNotificationCounter(client)
    const navigate = useNavigate()
    const composer = useComposer()
    const commandPalette = useCommandPalette()

    const go = (path: string) => {
        navigate(path)
    }

    return (
        <>
            <div
                style={{
                    width: '100%',
                    height: '100%',
                    paddingTop: 'env(safe-area-inset-top)',
                    paddingBottom: 'env(safe-area-inset-bottom)',
                    backgroundColor: theme.variant === 'classic' ? CssVar.backdropBackground : 'transparent',
                    color: CssVar.backdropText,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: CssVar.space(1)
                }}
            >
                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        gap: CssVar.space(1),
                        padding: `${CssVar.space(1)} ${CssVar.space(2)} 0`
                    }}
                    onClick={() => go(profilePath(client?.ccid || '', client?.currentProfile, client?.entity.alias))}
                >
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: CssVar.space(3),
                            // 隣のHeader(40pxの枠+下線)と下の区切り線の高さを揃える
                            height: '40px'
                        }}
                    >
                        <Avatar
                            ccid={client?.ccid || ''}
                            src={client?.profile.avatar}
                            style={{ width: '32px', height: '32px' }}
                        />
                        <Text style={{ flex: 1, minWidth: 0 }}>
                            <ProfileName document={client?.profileDocument} />
                        </Text>
                        <SwitchAccountButton />
                    </div>
                </div>
                {!homeStatus.online && (
                    <div style={{ padding: `0 ${CssVar.space(2)}` }}>
                        <ConnectionStatus />
                    </div>
                )}
                <Divider
                    style={{
                        borderColor: `rgb(from ${CssVar.backdropText} r g b / 0.2)`
                    }}
                />
                <List
                    dense
                    disablePadding
                    style={{
                        color: CssVar.backdropText
                    }}
                >
                    <ListItem icon={<MdHome size={24} />} onClick={() => go('/')}>
                        {t('home')}
                    </ListItem>
                    <ListItem
                        icon={<MdNotifications size={24} />}
                        endIcon={
                            <Badge
                                style={{
                                    color: CssVar.backdropBackground,
                                    backgroundColor: CssVar.backdropText
                                }}
                                count={unreadCount}
                            />
                        }
                        onClick={() => go('/notifications')}
                    >
                        {t('notifications')}
                    </ListItem>
                    <ListItem icon={<MdContacts size={24} />} onClick={() => go('/contacts')}>
                        {t('contacts')}
                    </ListItem>
                    <ListItem icon={<MdExplore size={24} />} onClick={() => go('/explorer')}>
                        {t('explore')}
                    </ListItem>
                    <ListItem icon={<MdList size={24} />} onClick={() => go('/lists')}>
                        {t('lists')}
                    </ListItem>
                    <ListItem icon={<MdTravelExplore size={24} />} onClick={() => commandPalette.open(true)}>
                        {t('query')}
                    </ListItem>
                    <ListItem icon={<MdSettings size={24} />} onClick={() => go('/settings')}>
                        {t('settings')}
                    </ListItem>
                </List>
                <Divider
                    style={{
                        borderColor: `rgb(from ${CssVar.backdropText} r g b / 0.2)`
                    }}
                />
                <SidebarLists />
                <Button
                    onClick={() => {
                        // 最前面のビューが提供するデフォルト投稿先で開く。文脈のないページではホームのみ
                        const postCtx = currentPostContext()
                        composer.open(postCtx.destinations, undefined, undefined, postCtx.profile)
                    }}
                    style={{ width: '100%', fontSize: '1rem' }}
                >
                    <MdCreate size={20} />
                    {t('post')}
                </Button>

                <Divider
                    style={{
                        marginTop: CssVar.space(2),
                        borderColor: `rgb(from ${CssVar.backdropText} r g b / 0.2)`
                    }}
                />

                <div
                    style={{
                        fontSize: '0.75rem',
                        whiteSpace: 'nowrap',
                        padding: CssVar.space(1),
                        textAlign: 'center'
                    }}
                >
                    Concrnt World App
                    <br />
                    <ExternalLink
                        style={{
                            color: CssVar.backdropText,
                            textDecoration: 'none'
                        }}
                        href="https://square.concrnt.net/"
                    >
                        {t('documentation')}
                    </ExternalLink>
                    {' / '}
                    <ExternalLink
                        style={{
                            color: CssVar.backdropText,
                            textDecoration: 'none'
                        }}
                        href="https://github.com/orgs/concrnt/discussions"
                    >
                        {t('forum')}
                    </ExternalLink>
                    {' / '}
                    <ExternalLink
                        style={{
                            color: CssVar.backdropText,
                            textDecoration: 'none'
                        }}
                        href="https://github.com/totegamma/concurrent-world"
                    >
                        GitHub
                    </ExternalLink>
                </div>
            </div>
        </>
    )
}
