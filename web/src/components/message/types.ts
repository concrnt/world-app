import type { Message, RerouteMessageSchema } from '@concrnt/worldlib'

export interface MessageProps<T> {
    message: Message<T>
    onClick?: (event: React.MouseEvent<HTMLDivElement>) => void
    lastUpdated?: number
    forceExpanded?: boolean
    detail?: boolean
    disableFooterAndLink?: boolean
    rerouted?: Message<RerouteMessageSchema>
}
