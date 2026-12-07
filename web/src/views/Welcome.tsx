import { resolveEntrypoint } from '../utils/entrypoint'
import { CssVar, Text, TextField } from '@concrnt/ui'
import Tilt from 'react-parallax-tilt'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate } from 'react-router-dom'
import type { Document, Entity } from '@concrnt/client'
import {
    Api,
    ComputeCCID,
    InMemoryAuthProvider,
    InMemoryKVS,
    LoadIdentity,
    LoadKey,
    NotFoundError,
    type Identity
} from '@concrnt/client'
import { AccountSetup } from './AccountSetup'
import { Passport } from '@concrnt/ui'
import type { ProfileSchema } from '@concrnt/worldlib'
import { semantics } from '@concrnt/worldlib'
import { resourceCache } from '../lib/cache'
import { useResetPreference } from '../contexts/Preference'
import { LoadingFull } from '../components/LoadingFull'
import { ResetSessionButton } from '../components/ResetSessionButton'
import { AuthActions, AuthBrand, AuthButton, AuthHeader, AuthScreen, authStyles } from './authLayout'

interface User {
    ccid: string
    entity?: Document<Entity>
    profile?: Document<ProfileSchema>
}

const readStoredString = (key: string): string | undefined => {
    const value = localStorage.getItem(key)
    if (!value) return undefined

    try {
        const parsed = JSON.parse(value)
        return typeof parsed === 'string' ? parsed : undefined
    } catch {
        return value
    }
}

export const WelcomeView = () => {
    const { t } = useTranslation('', { keyPrefix: 'views.welcome' })
    const [user, setUser] = useState<User | null>(null)
    const [updater, setUpdater] = useState<number>(0)
    const reset = useResetPreference()
    const [resolver, setResolver] = useState<string>(resolveEntrypoint())

    const masterKey = readStoredString('PrivateKey')
    const subKey = readStoredString('SubKey')

    const authProvider = useMemo(() => {
        if (!masterKey && !subKey) return null
        return new InMemoryAuthProvider(masterKey, subKey)
    }, [masterKey, subKey])

    const existingCCID = useMemo(() => {
        return authProvider?.getCCID()
    }, [authProvider])

    // ブラウザに残っているマスターキー(あれば)。登録が見つからない時に、新しい鍵を作るのではなく
    // この鍵のまま別サーバーへ登録し直すために使う。サブキーしか無ければnull(マスター署名が要るので登録できない)
    const masterIdentity = useMemo((): Identity | null => {
        if (!masterKey || !existingCCID) return null
        try {
            const mnemonic = readStoredString('Mnemonic')
            if (mnemonic) {
                const identity = LoadIdentity(mnemonic)
                if (identity?.CCID === existingCCID) return identity
            }
            const keypair = LoadKey(masterKey)
            if (!keypair) return null
            const ccid = ComputeCCID(keypair.publickey)
            if (ccid !== existingCCID) return null
            return {
                mnemonic: '',
                mnemonic_ja: '',
                privateKey: keypair.privatekey,
                publicKey: keypair.publickey,
                CCID: ccid
            }
        } catch {
            return null
        }
    }, [masterKey, existingCCID])

    const [state, setState] = useState<'initial' | 'missing' | 'ready' | 'error' | 'reregister'>('initial')
    const [loadError, setLoadError] = useState<string | null>(null)

    useEffect(() => {
        if (!existingCCID) return

        const ccid = existingCCID
        const kvs = new InMemoryKVS()
        const api = new Api(resolver, new InMemoryAuthProvider(), kvs)

        const load = async () => {
            // 「登録なし」と断定するのはサーバーが404を返した時だけ。通信失敗やサーバーエラーを
            // missingにすると、鍵がブラウザに残っているのに新規鍵生成への導線が開いてしまう
            let entity: Document<Entity> | undefined
            try {
                entity = await api.getEntity(ccid)
            } catch (e) {
                if (e instanceof NotFoundError) {
                    entity = undefined
                } else {
                    console.error('Failed to check registration', e)
                    setLoadError(e instanceof Error ? e.message : String(e))
                    setState('error')
                    return
                }
            }
            const profile = await api.getDocument<ProfileSchema>(semantics.profile(ccid, 'main')).catch(() => undefined)

            setUser({
                ccid,
                entity,
                profile
            })
            // ログアウト後はSubKeyが無くマスターキーだけが残る。その場合もreadyに落とし、
            // 続行時にClientProviderのマスターキー単独パスがサブキーを再発行して復帰する
            setState(entity && (subKey || masterKey) ? 'ready' : 'missing')
        }
        load().catch((e) => {
            console.error('Unexpected error while preparing account view', e)
        })
    }, [updater, resolver, existingCCID, authProvider, masterKey, subKey])

    const reload = () => {
        setUpdater((prev) => prev + 1)
    }

    if (!existingCCID) {
        return <Navigate to="/login" replace />
    }

    switch (state) {
        case 'initial':
            return <LoadingFull />
        case 'error':
            return (
                <AuthScreen>
                    <div style={{ flex: 1 }} />
                    <div
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: CssVar.space(2)
                        }}
                    >
                        <AuthBrand />
                        <Text
                            style={{
                                color: CssVar.uiText,
                                textAlign: 'center',
                                whiteSpace: 'pre-line'
                            }}
                        >
                            {t('loadFailed')}
                        </Text>
                        {loadError && (
                            <Text
                                variant="caption"
                                style={{
                                    color: CssVar.uiText,
                                    opacity: 0.6,
                                    textAlign: 'center',
                                    wordBreak: 'break-all'
                                }}
                            >
                                {loadError}
                            </Text>
                        )}
                        <Text
                            variant="caption"
                            style={{
                                color: CssVar.uiText,
                                opacity: 0.6,
                                textAlign: 'center',
                                wordBreak: 'break-all',
                                whiteSpace: 'pre-line'
                            }}
                        >
                            {t('checkingAccount', { ccid: existingCCID, resolver })}
                        </Text>
                    </div>
                    <div style={{ flex: 1 }} />
                    <AuthActions fixedBottom>
                        <AuthButton
                            onClick={() => {
                                setLoadError(null)
                                setState('initial')
                                reload()
                            }}
                        >
                            {t('retry')}
                        </AuthButton>
                    </AuthActions>
                </AuthScreen>
            )
        case 'missing':
            return (
                <RecoveryView
                    ccid={existingCCID}
                    reload={reload}
                    giveup={() => {
                        window.location.href = '/signup'
                    }}
                    reregister={masterIdentity ? () => setState('reregister') : undefined}
                    setDomain={(domain) => {
                        setResolver(domain)
                    }}
                />
            )
        case 'reregister':
            return (
                <AccountSetup
                    entrypoint={resolveEntrypoint()}
                    identity={masterIdentity!}
                    onBack={() => setState('missing')}
                />
            )
        case 'ready':
            return (
                <AuthScreen>
                    <AuthHeader title={t('welcomeBackTitle')} description={t('welcomeBackDescriptionBrowser')} />
                    <div style={authStyles.passportWrap}>
                        <Tilt glareEnable={true} glareBorderRadius="5%">
                            <Passport
                                ccid={user!.ccid}
                                name={user!.profile?.value.username ?? 'No Name'}
                                avatar={user!.profile?.value.avatar ?? ''}
                                host={user!.entity?.value.domain ?? 'Unknown'}
                                cdate=""
                            />
                        </Tilt>
                    </div>
                    <AuthActions fixedBottom>
                        <AuthButton
                            onClick={async () => {
                                if (user?.entity?.value.domain) {
                                    localStorage.setItem('Domain', user.entity.value.domain)
                                    // 起動がネットワークを待たないよう、自分のwell-known/entityをリソースキャッシュへ保存しておく(Client.createが直接読む)
                                    await new Api(user.entity.value.domain, new InMemoryAuthProvider(), resourceCache)
                                        .getEntity(user.ccid, undefined, { cache: 'no-cache' })
                                        .catch(console.error)
                                }
                                reset()
                                window.location.reload()
                            }}
                        >
                            {t('continueWithAccount')}
                        </AuthButton>
                        <ResetSessionButton
                            ccid={user!.ccid}
                            onDone={() => {
                                reload()
                            }}
                        >
                            {t('resetBrowserAccount')}
                        </ResetSessionButton>
                    </AuthActions>
                </AuthScreen>
            )
    }
}

const RecoveryView = (props: {
    reload: () => void
    // 新しい鍵で新規登録する(マスターキーがブラウザに無く、既存鍵では登録できない時だけ出す)
    giveup: () => void
    // ブラウザにある鍵(同じCCID)のまま別サーバーに新規登録する。マスターキーが無ければundefined
    reregister?: () => void
    setDomain?: (domain: string) => void
    ccid: string
}) => {
    const { t } = useTranslation('', { keyPrefix: 'views.welcome' })
    // unknown=未入力(何も表示しない)。「見つからない」と表示・断定するのはサーバーが404を返した時だけで、
    // 通信失敗はerrorとして区別する(誤って新規登録/削除に誘導しないため)
    const [found, setFound] = useState<'unknown' | 'found' | 'notfound' | 'error'>('unknown')
    const [domain, setDomain] = useState<string>()

    // 入力が変わったら判定結果を描画中にリセットする(照会完了までは何も表示しない)
    const [checkedDomain, setCheckedDomain] = useState<string | undefined>(undefined)
    if (domain !== checkedDomain) {
        setCheckedDomain(domain)
        setFound('unknown')
    }

    useEffect(() => {
        if (!domain) return

        // 打鍵ごとに照会が飛ばないようデバウンスする
        const timer = setTimeout(() => {
            const auth = new InMemoryAuthProvider()
            const kvs = new InMemoryKVS()
            const api = new Api(domain, auth, kvs)

            api.getEntity(props.ccid)
                .then((entity) => {
                    if (entity) {
                        setFound('found')
                        props.setDomain?.(entity.value.domain)
                    } else {
                        setFound('notfound')
                    }
                })
                .catch((e) => {
                    setFound(e instanceof NotFoundError ? 'notfound' : 'error')
                })
        }, 500)

        return () => {
            clearTimeout(timer)
        }
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- 照会は domain の入力に対してだけ行う(コールバックの作り直しでは再照会しない)
    }, [domain])

    return (
        <AuthScreen align="top">
            <AuthHeader title={t('recovery.title')} description={t('recovery.descriptionBrowser')} />
            <div style={authStyles.section}>
                <div style={authStyles.inputGroup}>
                    <Text style={{ color: CssVar.uiText }}>{t('recovery.serverAddress')}</Text>
                    <TextField
                        value={domain}
                        onChange={(e) => setDomain(e.target.value)}
                        placeholder={t('recovery.serverAddressPlaceholder')}
                    />
                </div>
                <Text style={authStyles.status}>
                    {found === 'found'
                        ? t('recovery.registrationFound')
                        : found === 'notfound'
                          ? t('recovery.registrationNotFound')
                          : found === 'error'
                            ? t('recovery.checkFailed')
                            : ''}
                </Text>
            </div>
            {found === 'found' ? (
                <AuthActions fixedBottom>
                    <AuthButton onClick={props.reload}>{t('recovery.continue')}</AuthButton>
                </AuthActions>
            ) : found === 'error' ? (
                // 通信失敗時は新規鍵生成/削除へ誘導しない。既存鍵での登録し直しは非破壊なので、
                // 手入力したサーバーが閉鎖済みのケースの脱出口として出す
                props.reregister ? (
                    <AuthActions fixedBottom>
                        <AuthButton onClick={props.reregister}>{t('registerWithExistingKey')}</AuthButton>
                    </AuthActions>
                ) : null
            ) : (
                <AuthActions fixedBottom>
                    {props.reregister ? (
                        <AuthButton onClick={props.reregister}>{t('registerWithExistingKey')}</AuthButton>
                    ) : (
                        <AuthButton onClick={props.giveup}>{t('recovery.registerNew')}</AuthButton>
                    )}
                    <ResetSessionButton
                        ccid={props.ccid}
                        onDone={() => {
                            props.reload()
                        }}
                    >
                        {t('recovery.deleteBrowserAccount')}
                    </ResetSessionButton>
                </AuthActions>
            )}
        </AuthScreen>
    )
}
