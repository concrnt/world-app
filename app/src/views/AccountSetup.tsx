import { invoke } from '@tauri-apps/api/core'
import { Text, CssVar, Modal } from '@concrnt/ui'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useResetPreference } from '../contexts/Preference'
import { TauriAuthProvider } from '../lib/authProvider'
import type { Document } from '@concrnt/client'
import { Api, InMemoryKVS, InMemoryAuthProvider } from '@concrnt/client'
import { useReloadClient } from '../contexts/Client'
import { getResourceCache } from '../lib/cache'
import { setupDefaultTimelines } from '../utils/clientSetup'
import { applyInvitation, loadStoredInvitation } from '../utils/invitation'
import { openUrl } from '@tauri-apps/plugin-opener'
import { Client, semantics } from '@concrnt/worldlib'
import Tilt from 'react-parallax-tilt'
import { Passport } from '@concrnt/ui'
import { AuthActions, AuthButton, AuthHeader, AuthScreen, AuthTextButton, authStyles } from './authLayout'
import { ServerSelector } from '../components/ServerSelector'

interface Props {
    entrypoint: string
    onBack?: () => void
    onComplete?: () => void
    embedded?: boolean
    // キーチェーンに既にある鍵のCCID。指定時は新しい鍵を生成せず、このCCIDでサーバー登録だけを行う
    // (登録サーバーが閉鎖された等でログインできないユーザーが、同じCCIDで別サーバーに登録し直すための経路)
    ccid?: string
}

export const AccountSetup = (props: Props) => {
    const [cdate] = useState(() => new Date().toLocaleDateString())
    const { t } = useTranslation('', { keyPrefix: 'views.accountSetup' })
    const reload = useReloadClient()
    const reset = useResetPreference()

    const [serverSelectorOpen, setServerSelectorOpen] = useState(false)

    const [domain, setDomain] = useState<string>(props.entrypoint)
    // initialize_masterの返り値をstateで保持する。多アカウント環境では
    // 「アクティブなアカウント」を再取得すると別のアカウントを掴む恐れがあるため、
    // このフローで生成したccidだけを一貫して使う。
    const [createdCCID, setCreatedCCID] = useState<string | null>(props.ccid ?? null)
    const [registrationPageOpened, setRegistrationPageOpened] = useState(false)
    const [accountCreated, setAccountCreated] = useState(false)
    const [finalizing, setFinalizing] = useState(false)
    const [finalizeError, setFinalizeError] = useState<string | null>(null)
    const [starting, setStarting] = useState(false)
    const [registrationError, setRegistrationError] = useState<string | null>(null)

    useEffect(() => {
        const timer = setInterval(async () => {
            if (!registrationPageOpened || !createdCCID) return
            if (accountCreated) {
                clearInterval(timer)
                return
            }

            const auth = new InMemoryAuthProvider()
            const kvs = new InMemoryKVS()
            const api = new Api(domain, auth, kvs)

            // 既存CCIDの登録し直しでは、登録前でも登録先がフェデレーション経由で持っている
            // 古いentity(旧サーバーを指す)を返しうるので、domainが登録先に切り替わるまで待つ
            const registration = await api.getEntity(createdCCID).catch(() => null)
            if (!registration || registration.value.domain !== domain) {
                console.log('Registration not found, waiting...')
                return
            }

            console.log('Registration found:', registration)
            setAccountCreated(true)

            clearInterval(timer)
        }, 3000)

        return () => {
            clearInterval(timer)
        }
    }, [registrationPageOpened, domain, accountCreated, createdCCID])

    const openRegistrationPage = async (domain: string) => {
        setRegistrationError(null)
        setStarting(true)
        try {
            // 二重実行しても新しいアカウントが増えるだけで既存の鍵には触れないが、
            // 孤児アカウントを作らないよう一度生成したccidを使い回す
            const ccid: string = createdCCID ?? (await invoke('initialize_master'))
            setCreatedCCID(ccid)

            const authProvider = new TauriAuthProvider(ccid)

            const document = {
                kind: 'entity' as const,
                author: ccid,
                schema: 'https://schema.concrnt.net/entity.json',
                value: {
                    domain
                },
                createdAt: new Date().toISOString()
            }

            const docString = JSON.stringify(document)
            const signature = await authProvider.signMaster(docString)

            const encodedDoc = btoa(docString).replace('+', '-').replace('/', '_').replace('==', '')

            void openUrl(`https://${domain}/register?document=${encodedDoc}&signature=${signature}`, 'inAppBrowser')

            setRegistrationPageOpened(true)
        } catch (err) {
            console.error('Failed to open registration page', err)
            setRegistrationError(err instanceof Error ? err.message : String(err))
        } finally {
            setStarting(false)
        }
    }

    const state = accountCreated ? 'done' : 'initial'

    return (
        <AuthScreen align="top" embedded={props.embedded}>
            {state === 'initial' && (
                <>
                    <AuthHeader
                        title={t('title')}
                        description={
                            props.ccid ? t('reregisterDescription', { ccid: props.ccid }) : t('chooseServerDescription')
                        }
                    />

                    <div style={authStyles.passportWrap}>
                        <Tilt glareEnable={true} glareBorderRadius="5%">
                            <Passport
                                ccid={createdCCID ?? 'con1......................................'}
                                name={'your name'}
                                avatar={''}
                                host={domain}
                                cdate={cdate}
                            />
                        </Tilt>
                    </div>

                    <div style={authStyles.section}>
                        <div style={authStyles.inputGroup}>
                            <Text style={{ color: CssVar.uiText }}>
                                {props.entrypoint === domain ? t('recommendedServer') : t('customServer')}
                            </Text>
                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'stretch',
                                    width: '100%',
                                    height: 44
                                }}
                            >
                                <div
                                    style={{
                                        flex: 1,
                                        minWidth: 0,
                                        padding: '8px 12px',
                                        borderRadius: `${CssVar.round(1)} 0 0 ${CssVar.round(1)}`,
                                        border: `1px solid ${CssVar.divider}`,
                                        color: CssVar.uiText,
                                        fontSize: 16
                                    }}
                                >
                                    {domain}
                                </div>
                                <button
                                    type="button"
                                    style={{
                                        padding: '0 14px',
                                        color: CssVar.uiBackground,
                                        border: `1px solid ${CssVar.uiText}`,
                                        borderLeft: 'none',
                                        borderRadius: `0 ${CssVar.round(1)} ${CssVar.round(1)} 0`,
                                        backgroundColor: CssVar.uiText,
                                        fontSize: 14,
                                        fontWeight: 700
                                    }}
                                    onClick={() => {
                                        setServerSelectorOpen(true)
                                    }}
                                >
                                    {t('change')}
                                </button>
                            </div>
                        </div>

                        <Text style={authStyles.status}>
                            {registrationPageOpened ? t('waitingForRegistration') : ''}
                        </Text>
                        {registrationError && (
                            <Text
                                style={{
                                    color: CssVar.uiError,
                                    textAlign: 'center',
                                    wordBreak: 'break-all',
                                    whiteSpace: 'pre-line'
                                }}
                            >
                                {t('registrationStartFailed')}
                                {'\n'}
                                {registrationError}
                            </Text>
                        )}
                    </div>

                    <AuthActions fixedBottom>
                        <AuthButton
                            disabled={starting}
                            onClick={async () => {
                                await openRegistrationPage(domain)
                            }}
                        >
                            {starting
                                ? t('preparing')
                                : props.entrypoint === domain
                                  ? t('startWithRecommendedServer')
                                  : t('startWithThisServer')}
                        </AuthButton>
                        <AuthTextButton onClick={props.onBack}>{t('back')}</AuthTextButton>
                    </AuthActions>
                </>
            )}
            {state === 'done' && (
                <>
                    <AuthHeader title={t('readyTitle')} description={t('readyDescriptionDevice')} />
                    <AuthActions fixedBottom>
                        {finalizeError && (
                            <Text
                                style={{
                                    color: CssVar.uiError,
                                    textAlign: 'center',
                                    wordBreak: 'break-all',
                                    whiteSpace: 'pre-line'
                                }}
                            >
                                {t('finalizeFailed')}
                                {'\n'}
                                {finalizeError}
                            </Text>
                        )}
                        <AuthButton
                            disabled={finalizing}
                            onClick={async () => {
                                setFinalizeError(null)
                                setFinalizing(true)
                                const ccid = createdCCID
                                if (typeof ccid !== 'string') {
                                    setFinalizeError(t('ccidMissing'))
                                    setFinalizing(false)
                                    return
                                }

                                try {
                                    const authProvider = new TauriAuthProvider(ccid)
                                    const kvs = new InMemoryKVS()

                                    const api = new Api(domain, authProvider, kvs)

                                    const ckid: string = await invoke('create_subkey', { ccid })

                                    const subkeyDoc: Document<any> = {
                                        kind: 'record',
                                        key: semantics.subkey(ccid, ckid),
                                        author: ccid,
                                        schema: 'https://schema.concrnt.net/subkey.json',
                                        value: {
                                            ckid
                                        },
                                        createdAt: new Date(),
                                        onUpdate: 'retain'
                                    }

                                    console.log('Committing subkey document:', subkeyDoc)
                                    await api.commit(subkeyDoc, domain, { useMasterkey: true })
                                    console.log('Subkey document committed')
                                    await invoke('set_domain', { domain, ccid })
                                    console.log('Domain set in backend')

                                    // 起動がネットワークを待たないよう、自分のwell-known/entityをリソースキャッシュへ保存し
                                    // (Client.createのネットワーク経路が書く)、ホーム/通知/アクティビティタイムラインも
                                    // ここで作っておく(起動後はこれらの存在を前提に描画し、検証は裏で行う)
                                    const client = await Client.create(
                                        domain,
                                        new TauriAuthProvider(ccid, ckid),
                                        getResourceCache(ccid)
                                    )
                                    await setupDefaultTimelines(client)
                                    // ゲストとして見ていた招待のホームをそのまま引き継ぐ
                                    const invitation = loadStoredInvitation()
                                    if (invitation) {
                                        await applyInvitation(client, invitation, 'home')
                                        localStorage.removeItem('invitation')
                                    }
                                    client.dispose()

                                    reset()
                                    console.log('Preferences reset')
                                    if (props.onComplete) {
                                        props.onComplete()
                                    } else {
                                        void reload()
                                        console.log('Client reloaded')
                                    }
                                } catch (err) {
                                    console.error('Failed to finalize registration', err)
                                    setFinalizeError(err instanceof Error ? err.message : String(err))
                                } finally {
                                    setFinalizing(false)
                                }
                            }}
                        >
                            {finalizing ? t('registering') : t('done')}
                        </AuthButton>
                    </AuthActions>
                </>
            )}
            <Modal open={serverSelectorOpen} onClose={() => setServerSelectorOpen(false)}>
                <ServerSelector
                    initialServer={domain}
                    onSelected={(selected) => {
                        setDomain(selected)
                        setServerSelectorOpen(false)
                    }}
                    onCancel={() => setServerSelectorOpen(false)}
                />
            </Modal>
        </AuthScreen>
    )
}
