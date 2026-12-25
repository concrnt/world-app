import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, CCImage, Divider, EmojipackCard, Text } from '@concrnt/ui'
import { Drawer } from '../ui/Drawer'
import { CssVar } from '../types/Theme'
import { type EmojiPackage, useEmojiPicker } from '../contexts/EmojiPicker'

export const EmojiPackEmbed = ({ pack }: { pack: EmojiPackage }) => {
    const { t } = useTranslation('', { keyPrefix: 'components.emojiPackEmbed' })
    const picker = useEmojiPicker()
    const [open, setOpen] = useState(false)
    const added = picker.packageURLs.includes(pack.packageURL)

    return (
        <>
            <EmojipackCard
                pack={pack}
                onClick={(e) => {
                    e.stopPropagation()
                    setOpen(true)
                }}
            />
            <Drawer open={open} onClose={() => setOpen(false)}>
                <div
                    style={{
                        flex: 1,
                        minHeight: 0,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: CssVar.space(3),
                        padding: CssVar.space(4)
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: CssVar.space(2) }}>
                        <CCImage
                            src={pack.iconURL}
                            maxHeight={128}
                            alt={pack.name}
                            style={{ width: '40px', height: '40px', objectFit: 'contain', flexShrink: 0 }}
                        />
                        <Text variant="h3">{pack.name}</Text>
                    </div>
                    {pack.description && <Text>{pack.description}</Text>}
                    {pack.credits && <Text style={{ opacity: 0.65 }}>by {pack.credits}</Text>}
                    <Divider />
                    <div
                        style={{
                            flex: 1,
                            minHeight: 0,
                            overflowY: 'auto',
                            touchAction: 'pan-y',
                            alignContent: 'start',
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fill, minmax(40px, 1fr))',
                            gap: CssVar.space(2),
                            justifyItems: 'center'
                        }}
                    >
                        {pack.emojis.map((emoji, i) => (
                            <span key={i} title={`:${emoji.shortcode}:`} style={{ display: 'flex' }}>
                                <CCImage
                                    src={emoji.imageURL}
                                    maxHeight={128}
                                    alt={emoji.shortcode}
                                    loading="lazy"
                                    style={{ width: '32px', height: '32px', objectFit: 'contain' }}
                                />
                            </span>
                        ))}
                    </div>
                    <Button disabled={added} onClick={() => picker.addEmojiPackage(pack.packageURL)}>
                        {added ? t('added') : t('add')}
                    </Button>
                </div>
            </Drawer>
        </>
    )
}
