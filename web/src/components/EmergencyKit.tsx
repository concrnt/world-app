import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { type FallbackProps } from 'react-error-boundary'
import { useTranslation } from 'react-i18next'

import buildTime from '~build/time'
import { branch, sha } from '~build/git'
import { version } from '~build/package'

// This is the top-level crash screen: it must render even when @concrnt/ui or
// the theme provider is what crashed, so it must not depend on either.
// Theme CSS variables are referenced with Themes.blue values as fallbacks.
const uiText = 'var(--ui-text, #ffffff)'
const uiBackground = 'var(--ui-background, #0476d9)'
const uiError = 'var(--ui-error, #ff7676)'

const messageSeed = Math.random()

const KitButton = (props: {
    children: ReactNode
    onClick?: () => void
    variant?: 'contained' | 'outlined'
    danger?: boolean
    big?: boolean
}) => {
    return (
        <button
            onClick={props.onClick}
            style={{
                width: '100%',
                minHeight: props.big ? 56 : 48,
                color: props.danger ? uiError : props.variant === 'outlined' ? uiText : uiBackground,
                backgroundColor: props.variant === 'outlined' ? 'transparent' : uiText,
                border: props.variant === 'outlined' ? `1px solid ${props.danger ? uiError : uiText}` : 'none',
                borderRadius: 'calc(var(--round, 4px) * 2)',
                fontSize: props.big ? '1.125rem' : '1rem',
                fontWeight: 700,
                fontFamily: 'inherit',
                cursor: 'pointer',
                padding: '8px 16px'
            }}
        >
            {props.children}
        </button>
    )
}

export function EmergencyKit({ error }: FallbackProps): ReactNode {
    const [crashedAt] = useState(() => new Date().toISOString())
    const errorMessage = error instanceof Error ? error.message : String(error)
    const errorStack = error instanceof Error ? error.stack : undefined
    const { t } = useTranslation('', { keyPrefix: 'emergency' })

    useEffect(() => {
        // do not refresh in 5 minutes
        const lastQuickFix = localStorage.getItem('lastQuickFix')
        if (lastQuickFix) {
            const diff = new Date().getTime() - new Date(lastQuickFix).getTime()
            if (diff < 5 * 60 * 1000) {
                return
            }
        }

        if (
            errorMessage.includes('Failed to fetch dynamically imported module') ||
            errorMessage.includes("'text/html' is not a valid JavaScript MIME type")
        ) {
            localStorage.setItem('lastQuickFix', new Date().toISOString())
            window.location.reload()
        }
    }, [errorMessage])

    const cleanReload = async (): Promise<void> => {
        localStorage.removeItem('lastQuickFix')

        if (window.caches) {
            const keys = await window.caches.keys()
            await Promise.all(
                keys.map((key) => {
                    return window.caches.delete(key)
                })
            )
        }
        if (window.indexedDB) {
            await new Promise((resolve) => {
                const req = window.indexedDB.deleteDatabase('concrnt')
                req.onsuccess = resolve
                req.onerror = resolve
                req.onblocked = resolve
            })
        }
        window.location.replace('/')
    }

    const softReset = (): void => {
        for (const key in localStorage) {
            if (['Domain', 'PrivateKey', 'Mnemonic', 'SubKey'].includes(key)) continue
            if (key.startsWith('EvacuatedKeys:')) continue
            localStorage.removeItem(key)
        }
        window.location.replace('/')
    }

    const hardReset = (): void => {
        // クラッシュ画面からでもマスターキーの削除はさせない(hard=ログアウト相当まで)。
        // 鍵を消す操作はバックアップDLを強制するResetSessionButtonだけに限定する
        for (const key in localStorage) {
            if (['PrivateKey', 'Mnemonic'].includes(key)) continue
            if (key.startsWith('EvacuatedKeys:')) continue
            localStorage.removeItem(key)
        }
        window.location.replace('/')
    }

    const report = `# Crash Report
Time: ${crashedAt}
Error: ${errorMessage}
Stack: ${errorStack}
UserAgent: ${navigator.userAgent}
Language: ${navigator.language}
Location: ${window.location.href}
Referrer: ${document.referrer}
Screen: ${window.screen.width}x${window.screen.height}
Viewport: ${window.innerWidth}x${window.innerHeight}

version: ${version}
branch: ${branch}
sha: ${sha}
buildTime: ${buildTime.toLocaleString()}`

    const sendReport = (): void => {
        // Obfuscated only to keep crawlers from picking the webhook up out of the repo.
        // Regenerate with: btoa(url.split('').map((c, i) => String.fromCharCode(c.charCodeAt(0) ^ key.charCodeAt(i % key.length))).join(''))
        const source =
            'CxsaEwFUWwIBBBYRCBcKTRpCBkYVEwZBFBcMHEIKBhZdVlZcVE8cUl9BVVZaU0dfTRhUWUpCJCtfJQNhDxwjWwY5MBQxOx4dQC8fLCBfCxR8JF9ECF09GyIHTFtINVItNio3JzR+GyAdLANYLwc/F10jDyc6NyMLOQ=='
        const key = 'concrnt-emergency-kit'
        const url = window
            .atob(source)
            .split('')
            .map((c, i) => String.fromCharCode(c.charCodeAt(0) ^ key.charCodeAt(i % key.length)))
            .join('')

        if (!url.startsWith('https://')) {
            alert(t('reportFailed'))
            return
        }

        fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content: report })
        })
            .then((res) => {
                if (!res.ok) {
                    alert(t('reportFailed'))
                    return
                }
                alert(t('reportSent'))
                window.location.replace('/')
            })
            .catch(() => {
                alert(t('reportFailed'))
            })
    }

    const messages = t('messages', { returnObjects: true }) as string[]
    const message = messages[(messages.length * messageSeed) | 0]

    return (
        <div
            style={{
                height: '100dvh',
                width: '100dvw',
                padding: 'calc(env(safe-area-inset-top) + 32px) 20px calc(env(safe-area-inset-bottom) + 20px)',
                boxSizing: 'border-box',
                color: uiText,
                backgroundColor: uiBackground,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                overflowY: 'auto'
            }}
        >
            <div
                style={{
                    width: '100%',
                    maxWidth: 440,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 20
                }}
            >
                <div
                    style={{
                        width: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        textAlign: 'center',
                        gap: 8
                    }}
                >
                    <h1 style={{ margin: 0, fontSize: '2rem', lineHeight: 1.2, fontWeight: 700 }}>{t('title')}</h1>
                    <div style={{ opacity: 0.78, lineHeight: 1.7 }}>{message}</div>
                </div>
                <KitButton big onClick={cleanReload}>
                    {t('reload')}
                </KitButton>
                <div
                    style={{
                        width: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'stretch',
                        gap: 12
                    }}
                >
                    <h2 style={{ margin: 0, fontSize: '1.25rem', lineHeight: 1.2, textAlign: 'center' }}>
                        {t('recoverTools')}
                    </h2>
                    <div style={{ opacity: 0.78, lineHeight: 1.7, textAlign: 'center' }}>{t('whenToUseTools')}</div>
                    <KitButton variant="outlined" onClick={softReset}>
                        {t('softReset')}
                    </KitButton>
                    <KitButton variant="outlined" danger onClick={hardReset}>
                        {t('hardReset')}
                    </KitButton>
                </div>
                <div
                    style={{
                        width: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'stretch',
                        gap: 12
                    }}
                >
                    <h2 style={{ margin: 0, fontSize: '1.25rem', lineHeight: 1.2, textAlign: 'center' }}>
                        {t('support')}
                    </h2>
                    <div style={{ opacity: 0.78, lineHeight: 1.7, textAlign: 'center' }}>{t('supportDesc')}</div>
                    <a
                        href="https://discord.gg/M2UbHquT8B"
                        style={{ color: uiText, fontWeight: 700, textAlign: 'center' }}
                    >
                        Discord
                    </a>
                </div>
                <div
                    style={{
                        width: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'stretch',
                        gap: 12
                    }}
                >
                    <h2 style={{ margin: 0, fontSize: '1.25rem', lineHeight: 1.2, textAlign: 'center' }}>Report</h2>
                    <KitButton variant="outlined" onClick={sendReport}>
                        {t('sendAnonymousReport')}
                    </KitButton>
                    <pre
                        style={{
                            width: '100%',
                            boxSizing: 'border-box',
                            margin: 0,
                            padding: 16,
                            borderRadius: 'calc(var(--round, 4px) * 2)',
                            backgroundColor: 'rgba(0, 0, 0, 0.25)',
                            fontSize: '0.75rem',
                            lineHeight: 1.5,
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-all',
                            textAlign: 'left'
                        }}
                    >
                        {report}
                    </pre>
                </div>
            </div>
        </div>
    )
}
