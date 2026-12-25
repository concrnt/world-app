import { fetchWithTimeout, renderUriTemplate } from '@concrnt/client'
import type { ReactNode } from 'react'
import { createContext, useCallback, useContext, useRef, useMemo } from 'react'
import type { Theme } from '@concrnt/ui'
import { useClient } from './Client'

export interface Summary {
    title: string
    icon: string
    description: string
    thumbnail: string
    sitename: string
    url: string
    vrchat?: {
        author: string
        capacity: number
        recommendedCapacity: number
        visits: number
        favorites: number
        instance?: {
            number: string
            region: string
            group: boolean
            ageGate: boolean
        }
    }
    emojipack?: boolean
    theme?: Theme
    resonite?: {
        type: 'world' | 'session'
        ended: boolean
        titleParts: { text: string; color?: string }[]
        creator: string
        launch: string
        visits: number
        currentUsers: number
        maxUsers: number
    }
}

export interface UrlSummaryState {
    getSummary: (url: string) => Promise<Summary | undefined>
}

const UrlSummaryContext = createContext<UrlSummaryState | undefined>(undefined)

interface Props {
    children: ReactNode
}

export const UrlSummaryProvider = (props: Props): ReactNode => {
    const { client } = useClient()
    const cache = useRef<Record<string, Promise<Summary | undefined>>>({})
    const host = client.server.domain

    const getSummary = useCallback(
        async (url: string): Promise<Summary | undefined> => {
            if (url in cache.current) return await cache.current[url]
            const endpoint =
                'world.concrnt.hyperproxy.summary' in (client.server?.endpoints ?? {})
                    ? renderUriTemplate(client.server, 'world.concrnt.hyperproxy.summary', { url })
                    : `/summary?url=${encodeURIComponent(url)}`
            const promise = fetchWithTimeout(`https://${host}${endpoint}`, {})
                .then(async (response) => {
                    if (!response.ok) return undefined
                    const json = await response.json()
                    return json as Summary
                })
                .catch(() => undefined)

            cache.current[url] = promise
            return promise
        },
        [client, host]
    )

    const value = useMemo(() => ({ getSummary }), [getSummary])

    return <UrlSummaryContext.Provider value={value}>{props.children}</UrlSummaryContext.Provider>
}

export function useUrlSummary(): UrlSummaryState | undefined {
    return useContext(UrlSummaryContext)
}
