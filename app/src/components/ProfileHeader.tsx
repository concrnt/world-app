import type { ReactNode, Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { Avatar, ButtonBase, CCWallpaper, Skeleton, Text, Tooltip, useTheme } from '@concrnt/ui'
import { useNavigation } from '../contexts/Navigation'
import { useMediaViewer } from '../contexts/MediaViewer'
import { CssVar } from '../types/Theme'

interface Props {
    // 読み込み中は未指定にするとアバターがスケルトンになる
    ccid?: string
    avatar?: string
    banner?: string
    // サブプロフィール表示中だけ渡す。メインプロフィールのアバターを右下に重ね、クリックでメインへ遷移する
    main?: { avatar?: string; onClick: () => void }
    actions?: ReactNode
    button?: ReactNode
    name: ReactNode
    nameRef?: Ref<HTMLDivElement>
    sub?: ReactNode
    children?: ReactNode
}

export const ProfileHeader = (props: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'views.profile' })
    const theme = useTheme()
    const navigation = useNavigation()
    const mediaViewer = useMediaViewer()

    return (
        <>
            <div style={{ position: 'relative' }}>
                <CCWallpaper
                    src={props.banner}
                    style={{
                        paddingTop: theme.variant === 'classic' ? 'env(safe-area-inset-top)' : undefined,
                        height: '120px'
                    }}
                >
                    <div
                        style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: CssVar.space(1),
                            gap: CssVar.space(1)
                        }}
                    >
                        <div
                            style={{
                                color: theme.variant === 'classic' ? CssVar.backdropText : CssVar.uiText,
                                height: '40px',
                                width: '40px'
                            }}
                        >
                            {navigation.backNode}
                        </div>
                        <div style={{ flex: 1 }} />
                        {props.actions}
                    </div>
                </CCWallpaper>
                <div
                    style={{
                        position: 'absolute',
                        transform: 'translateY(-50%)',
                        left: CssVar.space(2),
                        width: '100px',
                        height: '100px',
                        // Skeletonは半透明なので、壁紙に重なる上半分が透けないよう下地を敷く
                        borderRadius: '4px',
                        backgroundColor: props.ccid ? undefined : CssVar.contentBackground
                    }}
                >
                    {props.ccid ? (
                        <Avatar
                            ccid={props.ccid}
                            style={{
                                width: `100px`,
                                height: `100px`,
                                cursor: props.avatar ? 'pointer' : undefined
                            }}
                            src={props.avatar}
                            onClick={() => {
                                const avatar = props.avatar
                                if (!avatar) return
                                mediaViewer.open([{ mediaURL: avatar, mediaType: 'image/*' }])
                            }}
                        />
                    ) : (
                        <Skeleton width="100px" height="100px" style={{ borderRadius: '4px' }} />
                    )}
                    {props.ccid && props.main && (
                        <div style={{ position: 'absolute', right: '-6px', bottom: '-6px' }}>
                            <Tooltip content={<Text>{t('mainProfile')}</Text>}>
                                <ButtonBase
                                    aria-label={t('mainProfile')}
                                    style={{
                                        padding: 0,
                                        borderRadius: '6px',
                                        border: `2px solid ${CssVar.contentBackground}`,
                                        backgroundColor: CssVar.contentBackground,
                                        display: 'block'
                                    }}
                                    onClick={props.main.onClick}
                                >
                                    <Avatar
                                        ccid={props.ccid}
                                        src={props.main.avatar}
                                        style={{ width: '32px', height: '32px' }}
                                    />
                                </ButtonBase>
                            </Tooltip>
                        </div>
                    )}
                </div>
            </div>
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: CssVar.space(2),
                    padding: `0 ${CssVar.space(2)}`
                }}
            >
                <div
                    style={{
                        minHeight: `40px`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-end'
                    }}
                >
                    {props.button}
                </div>
                <div>
                    <div ref={props.nameRef}>
                        <Text
                            variant="h1"
                            style={{
                                fontWeight: 'bold',
                                display: 'flex',
                                alignItems: 'center',
                                gap: CssVar.space(1)
                            }}
                        >
                            {props.name}
                        </Text>
                    </div>
                    <Text
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: CssVar.space(1),
                            flexWrap: 'wrap'
                        }}
                    >
                        {props.sub}
                    </Text>
                </div>
                {props.children}
            </div>
        </>
    )
}
