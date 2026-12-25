import { useContext, useEffect, useState } from 'react'
import { EmojipackCard, IconButton, ThemeCard } from '@concrnt/ui'
import { useTranslation } from 'react-i18next'
import { type Summary, useUrlSummary } from '../contexts/UrlSummary'
import { useMediaProxy } from '../contexts/MediaProxy'
import { EmojiPickerContext, type EmojiPackage } from '../contexts/EmojiPicker'
import { useThemeLibrary } from '../contexts/Theme'
import { CssVar } from '../types/Theme'
import { ExternalLink } from './ExternalLink'

interface Props {
    url: string
    summary?: Partial<Summary>
}

export const UrlSummaryCard = (props: Props) => {
    const { t, i18n } = useTranslation('', { keyPrefix: 'components.urlSummaryCard' })
    const service = useUrlSummary()
    const { getImageURL } = useMediaProxy()
    const [fetched, setFetched] = useState<Summary | undefined>(undefined)
    const [errored, setErrored] = useState(false)

    const given = props.summary

    useEffect(() => {
        if (given || !service) return
        service
            .getSummary(props.url)
            .then((summary) => {
                if (summary) setFetched(summary)
                else setErrored(true)
            })
            .catch(() => {
                setErrored(true)
            })
    }, [props.url, service, given])

    const preview = given ?? fetched

    // EmojiPickerProvider/ThemeProviderの外(guest/welcome)ではundefined: 通常のカードに落とす/取込ボタンを出さない
    const picker = useContext(EmojiPickerContext)
    const { importTheme } = useThemeLibrary()
    const [pack, setPack] = useState<EmojiPackage | null>(null)
    const isEmojipack = preview?.emojipack
    const loadEmojiPackage = picker?.loadEmojiPackage

    useEffect(() => {
        if (!isEmojipack || !loadEmojiPackage) return
        void loadEmojiPackage(props.url).then(setPack)
    }, [props.url, isEmojipack, loadEmojiPackage])

    if (errored || (!service && !preview)) return null

    let hostname = ''
    try {
        hostname = new URL(props.url).hostname
    } catch {
        hostname = props.url
    }

    if (!preview) {
        return (
            <div
                style={{
                    display: 'flex',
                    height: '80px',
                    width: '100%',
                    overflow: 'hidden',
                    borderRadius: CssVar.round(1),
                    border: `1px solid ${CssVar.divider}`
                }}
            >
                <div
                    style={{
                        width: '80px',
                        height: '80px',
                        flexShrink: 0,
                        backgroundColor: CssVar.divider
                    }}
                />
                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                        padding: '8px',
                        flex: 1,
                        overflow: 'hidden'
                    }}
                >
                    <div
                        style={{
                            height: '14px',
                            width: '60%',
                            backgroundColor: CssVar.divider,
                            borderRadius: '4px'
                        }}
                    />
                    <div
                        style={{
                            height: '12px',
                            width: '90%',
                            backgroundColor: CssVar.divider,
                            borderRadius: '4px'
                        }}
                    />
                    <div
                        style={{
                            height: '12px',
                            width: '40%',
                            backgroundColor: CssVar.divider,
                            borderRadius: '4px'
                        }}
                    />
                </div>
            </div>
        )
    }

    if (picker && pack) {
        const added = picker.packageURLs.includes(props.url)
        return (
            <EmojipackCard
                pack={pack}
                action={
                    <IconButton
                        disabled={added}
                        onClick={(e) => {
                            e.stopPropagation()
                            void picker.addEmojiPackage(props.url)
                        }}
                        style={{ color: CssVar.contentText, opacity: added ? 0.4 : 1 }}
                    >
                        {added ? (
                            <svg
                                width="20"
                                height="20"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                <polyline points="20 6 9 17 4 12" />
                            </svg>
                        ) : (
                            <svg
                                width="20"
                                height="20"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                <line x1="12" y1="5" x2="12" y2="19" />
                                <line x1="5" y1="12" x2="19" y2="12" />
                            </svg>
                        )}
                    </IconButton>
                }
            />
        )
    }

    const theme = preview.theme
    if (theme) {
        return (
            <ThemeCard
                theme={theme}
                action={
                    importTheme && (
                        <IconButton
                            onClick={(e) => {
                                e.stopPropagation()
                                void importTheme(theme)
                            }}
                            style={{ color: theme.content.text }}
                        >
                            <svg
                                width="20"
                                height="20"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                <polyline points="7 10 12 15 17 10" />
                                <line x1="12" y1="15" x2="12" y2="3" />
                            </svg>
                        </IconButton>
                    )
                }
            />
        )
    }

    const { vrchat, resonite } = preview
    if (vrchat || resonite) {
        const compact = new Intl.NumberFormat(i18n.language, { notation: 'compact' })
        const stats: string[] = []
        if (vrchat) {
            if (vrchat.instance) {
                stats.push(t(vrchat.instance.group ? 'groupPublic' : 'public'))
                if (vrchat.instance.region) stats.push(vrchat.instance.region)
                if (vrchat.instance.ageGate) stats.push(t('ageGate'))
            } else {
                stats.push(t('visits', { n: compact.format(vrchat.visits) }))
                stats.push(t('favorites', { n: compact.format(vrchat.favorites) }))
            }
            if (vrchat.capacity) stats.push(t('capacity', { n: vrchat.capacity }))
            if (vrchat.recommendedCapacity) stats.push(t('recommended', { n: vrchat.recommendedCapacity }))
        } else if (resonite) {
            if (resonite.type === 'world') stats.push(t('visits', { n: compact.format(resonite.visits) }))
            else if (resonite.ended) stats.push(t('ended'))
            else stats.push(t('participants', { current: resonite.currentUsers, max: resonite.maxUsers }))
        }

        return (
            <div
                style={{
                    width: '100%',
                    maxWidth: '500px',
                    overflow: 'hidden',
                    borderRadius: CssVar.round(1),
                    border: `1px solid ${CssVar.divider}`,
                    backgroundColor: '#11151d',
                    color: '#e1e1e0'
                }}
            >
                <ExternalLink href={props.url} style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
                    {preview.thumbnail && (
                        <div
                            style={{
                                aspectRatio: '16 / 9',
                                backgroundSize: 'cover',
                                backgroundPosition: 'center',
                                backgroundImage: `url(${getImageURL(preview.thumbnail, { maxWidth: 1024 })})`
                            }}
                        />
                    )}
                    <div
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '2px',
                            padding: '8px 10px',
                            lineHeight: 1.3,
                            overflowWrap: 'anywhere'
                        }}
                    >
                        <div style={{ fontSize: '11px', opacity: 0.7 }}>
                            {vrchat
                                ? vrchat.instance
                                    ? t('vrchatInstance', { number: vrchat.instance.number })
                                    : t('vrchatWorld')
                                : t(resonite?.type === 'session' ? 'resoniteSession' : 'resoniteWorld')}
                        </div>
                        <div style={{ fontWeight: 'bold', fontSize: '15px' }}>
                            {resonite
                                ? resonite.titleParts.map((part, i) => (
                                      <span
                                          key={i}
                                          style={{
                                              // 暗いパネルの上でも読めるように元の色を白に寄せる
                                              color: part.color && `color-mix(in srgb, ${part.color} 65%, white)`
                                          }}
                                      >
                                          {part.text}
                                      </span>
                                  ))
                                : preview.title}
                        </div>
                        <div style={{ fontSize: '12px', opacity: 0.7 }}>{vrchat?.author ?? resonite?.creator}</div>
                        {preview.description && (
                            <div
                                style={{
                                    fontSize: '12px',
                                    overflow: 'hidden',
                                    display: '-webkit-box',
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: 'vertical'
                                }}
                            >
                                {preview.description}
                            </div>
                        )}
                        <div style={{ fontSize: '11px', opacity: 0.7 }}>{stats.join(' · ')}</div>
                    </div>
                </ExternalLink>
                {resonite && !resonite.ended && (
                    <a
                        href={resonite.launch}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            display: 'block',
                            padding: '8px 10px',
                            borderTop: '1px solid #2b2f35',
                            textAlign: 'center',
                            textDecoration: 'none',
                            fontSize: '13px',
                            fontWeight: 'bold',
                            color: '#61d1fa'
                        }}
                    >
                        {t('openInResonite')}
                    </a>
                )}
            </div>
        )
    }

    const image = preview.thumbnail || preview.icon

    return (
        <ExternalLink
            href={props.url}
            style={{
                display: 'flex',
                height: '80px',
                width: '100%',
                overflow: 'hidden',
                textDecoration: 'none',
                color: 'inherit',
                borderRadius: CssVar.round(1),
                border: `1px solid ${CssVar.divider}`
            }}
        >
            {image && (
                <div
                    style={{
                        width: '80px',
                        height: '80px',
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                        backgroundImage: `url(${getImageURL(image, { maxWidth: 512 })})`,
                        flexShrink: 0
                    }}
                />
            )}
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '6px 8px',
                    height: '80px',
                    overflow: 'hidden',
                    flex: 1,
                    gap: '2px',
                    boxSizing: 'border-box'
                }}
            >
                <div
                    style={{
                        fontWeight: 'bold',
                        fontSize: '13px',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        lineHeight: 1.3,
                        flexShrink: 0
                    }}
                >
                    {preview.title || hostname}
                </div>
                <div
                    style={{
                        fontSize: '12px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        flexShrink: 0,
                        lineHeight: 1.3,
                        opacity: 0.7,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical'
                    }}
                >
                    {preview.description || ''}
                </div>
                <div
                    style={{
                        fontSize: '11px',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        opacity: 0.5,
                        lineHeight: 1.3,
                        marginTop: 'auto',
                        flexShrink: 0
                    }}
                >
                    {hostname}
                </div>
            </div>
        </ExternalLink>
    )
}
