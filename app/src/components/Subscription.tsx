import { useClient } from '../contexts/Client'
import { Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { CCImage, Checkbox, Text, List, ListItem } from '@concrnt/ui'
import { CssVar } from '../types/Theme'
import { useSubscribe } from '../hooks/useSubscribe'
import type { PinnedListItemClass } from '@concrnt/worldlib'
import type { List as ListType } from '@concrnt/worldlib'

export const Subscription = ({ target }: { target: string }) => {
    const { t } = useTranslation('', { keyPrefix: 'components.subscription' })
    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: CssVar.space(4),
                width: '100%'
            }}
        >
            <Text variant="h3">{t('addToList')}</Text>
            <Suspense fallback={<Text>Loading...</Text>}>
                <Lists target={target} />
            </Suspense>
        </div>
    )
}

const Lists = ({ target }: { target: string }) => {
    const { client } = useClient()
    const [pinnedLists] = useSubscribe(client.pinnedLists)

    return (
        <List>
            {pinnedLists.map((pin) => (
                <Pin key={pin.uri} pin={pin} target={target} />
            ))}
        </List>
    )
}

const Pin = ({ pin, target }: { pin: PinnedListItemClass; target: string }) => {
    const [list] = useSubscribe(pin.list)
    if (!list) return null

    return <Item list={list} target={target} />
}

const Item = ({ list, target }: { list: ListType; target: string }) => {
    const { client } = useClient()

    const [items] = useSubscribe(list.items)
    const contains = items.includes(target) ?? false

    return (
        <ListItem
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: CssVar.space(2),
                padding: `${CssVar.space(2)} 0`,
                borderBottom: `1px solid ${CssVar.divider}`
            }}
            secondaryAction={
                <Checkbox
                    checked={contains}
                    onChange={(checked) => {
                        if (!client) return
                        if (checked) {
                            // add
                            void list.addItem(client, target)
                        } else {
                            // remove
                            void list.removeItem(client, target)
                        }
                    }}
                />
            }
        >
            <span style={{ display: 'flex', alignItems: 'center', gap: CssVar.space(1) }}>
                {list.iconURL && (
                    <CCImage
                        src={list.iconURL}
                        maxHeight={128}
                        alt=""
                        style={{
                            height: '1.125rem',
                            flexShrink: 0
                        }}
                    />
                )}
                <Text>{list.title}</Text>
            </span>
        </ListItem>
    )
}
