import { useClient } from '../contexts/Client'
import { useDomainStatus } from '../hooks/useDomainStatus'
import { useTranslation } from 'react-i18next'

import { ListItem, Divider, Text, useTheme, List, Avatar } from '@concrnt/ui'
import { ExternalLink } from './ExternalLink'

import { MdPerson } from 'react-icons/md'
import { MdSettings } from 'react-icons/md'
import { MdTravelExplore } from 'react-icons/md'
import { MdList } from 'react-icons/md'

import { CssVar } from '../types/Theme'

import { SwitchAccountButton } from './SwitchAccountButton'
import { ConnectionStatus } from './ConnectionStatus'
import { ProfileName } from './ProfileName'
import { useNavigate } from 'react-router-dom'
import { useCommandPalette } from '../contexts/CommandPalette'
import { profilePath } from '@concrnt/worldlib'

interface Props {
    onClose?: () => void
}

// モバイル幅のドロワーの中身。app/src/components/Sidebar.tsx のミラー
// (ボトムタブと重複するホーム/通知等は持たず、プロフィール/リスト/照会/設定に絞る)
export const DrawerMenu = (props: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'components.sidebar' })
    const theme = useTheme()
    const { client } = useClient()
    const homeStatus = useDomainStatus()
    const navigate = useNavigate()
    const commandPalette = useCommandPalette()

    const go = (path: string) => {
        navigate(path)
        props.onClose?.()
    }

    return (
        <>
            <div
                style={{
                    width: '100%',
                    height: '100%',
                    paddingTop: 'env(safe-area-inset-top)',
                    paddingBottom: 'env(safe-area-inset-bottom)',
                    backgroundColor: theme.variant === 'classic' ? CssVar.backdropBackground : 'transparent'
                }}
            >
                <div
                    style={{
                        backgroundColor: CssVar.backdropBackground,
                        color: CssVar.backdropText,
                        display: 'flex',
                        padding: CssVar.space(1),
                        flexDirection: 'column',
                        gap: CssVar.space(1),
                        height: '100%',
                        borderRadius: '0 8px 8px 0'
                    }}
                >
                    <div
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'center',
                            padding: `${CssVar.space(1)} ${CssVar.space(2)}`,
                            gap: CssVar.space(1)
                        }}
                        onClick={() =>
                            go(profilePath(client?.ccid || '', client?.currentProfile, client?.entity.alias))
                        }
                    >
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: CssVar.space(3)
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
                    <Divider style={{ borderColor: `rgb(from ${CssVar.backdropText} r g b / 0.2)` }} />
                    <List
                        dense
                        disablePadding
                        style={{
                            color: CssVar.backdropText
                        }}
                    >
                        <ListItem
                            icon={<MdPerson size={24} />}
                            onClick={() =>
                                go(profilePath(client?.ccid || '', client?.currentProfile, client?.entity.alias))
                            }
                        >
                            {t('profile')}
                        </ListItem>
                        <ListItem icon={<MdList size={24} />} onClick={() => go('/lists')}>
                            {t('lists')}
                        </ListItem>
                        <ListItem
                            icon={<MdTravelExplore size={24} />}
                            onClick={() => {
                                commandPalette.open()
                                props.onClose?.()
                            }}
                        >
                            {t('query')}
                        </ListItem>
                        <ListItem icon={<MdSettings size={24} />} onClick={() => go('/settings')}>
                            {t('settings')}
                        </ListItem>
                    </List>
                    <div style={{ flex: 1 }} />
                    <Divider style={{ borderColor: `rgb(from ${CssVar.backdropText} r g b / 0.2)` }} />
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
            </div>
        </>
    )
}
