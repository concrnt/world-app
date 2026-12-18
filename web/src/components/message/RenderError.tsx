import { useEffect, useState } from 'react'
import { NetworkError, NotFoundError, ServerOfflineError, TimeoutError } from '@concrnt/client'
import { Text } from '@concrnt/ui'
import { useTranslation } from 'react-i18next'
import type { FallbackProps } from 'react-error-boundary'
import { ErrorNotice } from './ErrorNotice'
import { useDomainStatus } from '../../hooks/useDomainStatus'

interface Props extends FallbackProps {
    uri?: string
    hint?: string
    source?: string
    content?: string
}

export const RenderError = ({ error, resetErrorBoundary, uri, hint, source, content }: Props) => {
    const { t } = useTranslation('', { keyPrefix: 'components.renderError' })

    if (error instanceof NotFoundError) {
        return (
            <div
                style={{
                    padding: '0 8px'
                }}
            >
                <Text variant="caption">{t('messageDeleted')}</Text>
            </div>
        )
    }

    const message = error instanceof Error ? error.message : String(error)
    // エラー内容はiボタンのドロワーで常に確認できるようにする(開発者モードでの出し分けはしない)
    // WebKitのstackにはメッセージが含まれないので、含まれていなければ先頭に足す
    const stack = String((error as any)?.stack ?? '')
    const detail = [
        uri && `uri: ${uri}`,
        hint && `hint: ${hint}`,
        source && `source: ${source}`,
        content && `content: ${content}`,
        stack.includes(message) ? stack : `${message}\n${stack}`
    ]
        .filter(Boolean)
        .join('\n')
    // 到達できなかったホスト。ServerOfflineErrorはApiの判定済み、Timeout/NetworkErrorはゲート前の生の失敗
    const offlineHost =
        error instanceof ServerOfflineError
            ? error.host
            : error instanceof TimeoutError || error instanceof NetworkError
              ? URL.parse(error.url)?.host
              : undefined

    if (offlineHost) {
        return (
            <OfflineFallback
                host={offlineHost}
                detail={detail}
                uri={uri}
                hint={hint}
                resetErrorBoundary={resetErrorBoundary}
            />
        )
    }

    return (
        <div
            style={{
                padding: '0 8px'
            }}
        >
            <ErrorNotice message={t('cannotDisplay')} detail={detail} uri={uri} hint={hint} />
        </div>
    )
}

interface OfflineFallbackProps {
    host: string
    detail: string
    uri?: string
    hint?: string
    resetErrorBoundary: () => void
}

// 失敗したホストの復帰を購読し、戻ったら境界をresetして取り直させる。
// worldlib側がそのホスト由来の失敗キャッシュを通知前に破棄しているので、resetは新しい取得になる。
// 同じ失敗を即再throwしてこのfallbackが再マウントしてもerrorAtが更新されるため、reset→失敗→resetのループにはならない
const OfflineFallback = ({ host, detail, uri, hint, resetErrorBoundary }: OfflineFallbackProps) => {
    const { t } = useTranslation('', { keyPrefix: 'components.renderError' })
    const { t: tc } = useTranslation('', { keyPrefix: 'components.connectionStatus' })
    const status = useDomainStatus(host)
    const [errorAt] = useState(() => Date.now())
    const [secondsLeft, setSecondsLeft] = useState<number | null>(null)

    useEffect(() => {
        if (status.online && status.onlineSince > errorAt) resetErrorBoundary()
    }, [status.online, status.onlineSince, errorAt, resetErrorBoundary])

    useEffect(() => {
        const tick = () => {
            const at = status.nextRetryAt
            setSecondsLeft(at === null ? null : Math.max(0, Math.ceil((at - Date.now()) / 1000)))
        }
        tick()
        const timer = setInterval(tick, 1000)
        return () => clearInterval(timer)
    }, [status.nextRetryAt])

    return (
        <div
            style={{
                padding: '0 8px'
            }}
        >
            <ErrorNotice message={t('serverOffline')} detail={detail} uri={uri} hint={hint} />
            <Text variant="caption">
                {host}
                {status.online
                    ? ''
                    : secondsLeft === null
                      ? ` ${tc('retrying')}`
                      : ` ${tc('retryIn', { seconds: secondsLeft })}`}
            </Text>
        </div>
    )
}
