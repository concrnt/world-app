import { invoke } from '@tauri-apps/api/core'
import { CssVar, Text, TextField } from '@concrnt/ui'
import Tilt from 'react-parallax-tilt'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AccountSetup } from '../views/AccountSetup'
import { AccountImport } from '../views/AccountImport'
import type { Document, Entity, SignedDocument } from '@concrnt/client'
import { Api, InMemoryKVS, InMemoryAuthProvider, NotFoundError, parseCCURI, ServerOfflineError } from '@concrnt/client'
import { Passport } from '@concrnt/ui'
import type { ProfileSchema } from '@concrnt/worldlib'
import { Client, semantics } from '@concrnt/worldlib'
import { TauriAuthProvider } from '../lib/authProvider'
import { getResourceCache } from '../lib/cache'
import type { AccountSummary } from '../lib/accounts'
import { listAccounts, performAccountSwitch } from '../lib/accounts'
import { AccountListItem } from '../components/AccountListItem'
import { useResetPreference } from '../contexts/Preference'
import { LoadingFull } from '../components/LoadingFull'
import { AuthActions, AuthBrand, AuthButton, AuthHeader, AuthScreen, AuthTextButton, authStyles } from './authLayout'
import { ResetSessionButton } from '../components/ResetSessionButton'
import { getLaunchDeepLink, onDeepLink } from '../lib/deeplink'
import { parseInvitationURL, resolveQueryTarget } from '../lib/query'
import { InvitationView } from './Invitation'

/*
- 完全に初期状態 <initial>
    -> 新規作成
    -> インポート
- CCIDはあるが、サーバー登録がない/みつからない状態 <missing>
    -> 続きから
        -> 作成したことがある？
            -> 登録サーバーを探す
            -> 新しく登録
- CCIDもあり、登録サーバーもある状態 <ready>
    -> このアカウントで続行
    -> 別のアカウントにする (要注意)
*/

export const resolveEntrypoint = (): string => {
    const hostname = window.location.hostname
    if (hostname === 'localhost' || hostname === 'tauri.localhost') {
        return 'ariake.concrnt.net'
    }
    return hostname
}

interface User {
    ccid: string
    entity?: Document<Entity>
    profile?: Document<ProfileSchema>
}

export const WelcomeView = () => {
    const { t } = useTranslation('', { keyPrefix: 'views.welcome' })
    const [state, setState] = useState<
        'initial' | 'welcome' | 'signup' | 'signin' | 'missing' | 'ready' | 'error' | 'reregister' | 'invitationCode'
    >('initial')
    // 'reregister'(既存CCIDで別サーバーに登録し直す)から「戻る」で復帰する画面
    const [reregisterReturn, setReregisterReturn] = useState<'ready' | 'missing' | 'error'>('ready')
    // 登録情報は見つかったが、その登録サーバーに到達できなかった(閉鎖等)ドメイン
    const [domainOffline, setDomainOffline] = useState<string | null>(null)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [existingCCID, setExistingCCID] = useState<string | null>(null)
    const [user, setUser] = useState<User | null>(null)
    const [updater, setUpdater] = useState<number>(0)
    const [continuing, setContinuing] = useState(false)
    const [continueError, setContinueError] = useState<string | null>(null)
    const reset = useResetPreference()
    const [invitation, setInvitation] = useState<{ client: Client; uri: string; hint?: string } | null>(null)
    const [invitationCode, setInvitationCode] = useState('')
    const [invitationCodeError, setInvitationCodeError] = useState(false)
    // null = 未解決。端末に残っている自分の登録サーバー(AccountRecord.domain)を最優先で使い、
    // 無ければエントリポイント(ariake)、それでも見つからなければRecoveryViewの手入力にフォールバックする。
    // エントリポイントはhint無しでは他ドメインのユーザーを解決できないため、これが無いと
    // ログアウト後に他サーバーのユーザーが常に「登録なし」に誤診される
    const [resolver, setResolver] = useState<string | null>(null)
    // 端末に保存されている全アカウント(鍵)。エラー/登録なし画面で「どの鍵を見ているか」「他の鍵があるか」を
    // 見せて切り替えられるようにするための診断用。取得失敗は空扱いにして画面を止めない
    const [accounts, setAccounts] = useState<AccountSummary[]>([])

    useEffect(() => {
        void invoke('plugin:ota|mark_healthy')
    }, [])

    useEffect(() => {
        const load = async () => {
            // アカウント読み取り(get_active_ccid)の失敗だけをエラー画面に落とす。
            // 失敗を「アカウント無し」とみなしてオンボーディングに落とすと、鍵が端末に残っているのに
            // 新規作成へ誘導してしまうため。後続のサーバー通信の失敗はここに含めない(別途catchする)。
            let ccid: string | null
            try {
                ccid = await invoke<string | null>('get_active_ccid')
            } catch (e) {
                console.error('Failed to load active account', e)
                setExistingCCID(null)
                setUser(null)
                setLoadError(e instanceof Error ? e.message : String(e))
                setState('error')
                return
            }

            if (typeof ccid !== 'string') {
                setExistingCCID(null)
                setUser(null)
                setState('welcome')
                return
            }
            setExistingCCID(ccid)

            let accountList: AccountSummary[] = []
            try {
                accountList = await listAccounts()
            } catch (e) {
                console.error('Failed to list accounts', e)
            }
            setAccounts(accountList)

            // resolverの初期化は一度きり(RecoveryViewの手入力によるsetResolverをloadが巻き戻さないため)。
            // setResolverでeffectが再実行され、次周回で照会に進む
            if (resolver === null) {
                const accountDomain = accountList.find((a) => a.ccid === ccid)?.domain ?? null
                setResolver(accountDomain ?? resolveEntrypoint())
                return
            }

            const authProvider = new InMemoryAuthProvider()
            const kvs = new InMemoryKVS()

            const api = new Api(resolver, authProvider, kvs)

            // 「登録なし」と断定するのはサーバーが404を返した時だけ。通信失敗やサーバーエラーを
            // missingにすると、鍵が端末に残っているのに新規鍵生成への導線が開いてしまう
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
            // プロフィールは登録サーバーから引く。閉鎖等で到達できなければ、続行を押す前から
            // 「このCCIDで別のサーバーに登録し直す」導線を出すために覚えておく
            setDomainOffline(null)
            const profile = await api.getDocument<ProfileSchema>(semantics.profile(ccid, 'main')).catch((e) => {
                if (e instanceof ServerOfflineError) setDomainOffline(e.host)
                return undefined
            })

            setUser({
                ccid,
                entity,
                profile
            })
            setState(entity ? 'ready' : 'missing')
        }
        load().catch((e) => {
            // get_active_ccid成功後の想定外の例外。鍵は読めているので、キーチェーン起因ではない。
            console.error('Unexpected error while preparing account view', e)
        })
    }, [updater, resolver])

    const reload = () => {
        setUpdater((prev) => prev + 1)
    }

    // 招待リンク(<origin>/invitation/...)か招待URI(cckv://)のhint(招待者のサーバー)へ
    // ゲストとしてつないで解決する。招待でなければfalse
    const openInvitation = async (input: string): Promise<boolean> => {
        const hint = (parseInvitationURL(input) ?? parseCCURI(input)).hint
        const client = await Client.createAsGuest(hint ?? resolveEntrypoint())
        const target = await resolveQueryTarget(client, input)
        if (target.kind !== 'invitation') {
            client.dispose()
            return false
        }
        setInvitation({ client, uri: target.uri, hint: target.hint })
        return true
    }

    // ログイン前に開かれた招待はここで受け取る。招待以外のリンクはログイン後へは持ち越さない
    // (getLaunchDeepLinkは一度しか渡さないため)
    useEffect(() => {
        const handle = (url: string) => {
            if (url.startsWith('cckv://')) openInvitation(url).catch(console.error)
        }
        getLaunchDeepLink()
            .then((url) => {
                if (url) handle(url)
            })
            .catch(() => {})

        let unlisten: (() => void) | undefined
        let cancelled = false
        onDeepLink(handle)
            .then((f) => {
                if (cancelled) f()
                else unlisten = f
            })
            .catch(() => {})
        return () => {
            cancelled = true
            unlisten?.()
        }
    }, [])

    if (invitation) {
        return (
            <InvitationView
                client={invitation.client}
                uri={invitation.uri}
                hint={invitation.hint}
                onBack={() => {
                    invitation.client.dispose()
                    setInvitation(null)
                }}
            />
        )
    }

    const startReregister = (from: 'ready' | 'missing' | 'error') => {
        setReregisterReturn(from)
        setState('reregister')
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
                        {existingCCID && (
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
                                {t('checkingAccount', { ccid: existingCCID, resolver: resolver ?? '-' })}
                            </Text>
                        )}
                    </div>
                    <StoredAccounts accounts={accounts} />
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
                        {/* 端末に残っている登録サーバー(resolver)が閉鎖済みだと再試行では永久に抜けられないので、
                            鍵がある限り同じCCIDで別サーバーへ登録し直す脱出口を出す */}
                        {existingCCID && (
                            <AuthButton variant="outlined" onClick={() => startReregister('error')}>
                                {t('registerWithExistingKey')}
                            </AuthButton>
                        )}
                    </AuthActions>
                </AuthScreen>
            )
        case 'signup':
            return <AccountSetup entrypoint={resolver ?? resolveEntrypoint()} onBack={() => setState('welcome')} />
        case 'reregister':
            // resolverは閉鎖済みドメインのことがあるので、登録先候補はエントリポイントから選び直す
            return (
                <AccountSetup
                    entrypoint={resolveEntrypoint()}
                    ccid={existingCCID!}
                    onBack={() => setState(reregisterReturn)}
                />
            )
        case 'signin':
            return <AccountImport onImported={reload} onBack={() => setState('welcome')} />
        case 'welcome':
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
                            variant="caption"
                            style={{
                                color: CssVar.uiText,
                                opacity: 0.72,
                                textAlign: 'center'
                            }}
                        >
                            World App
                        </Text>
                    </div>
                    <div style={{ flex: 1 }} />
                    <AuthActions fixedBottom>
                        <AuthButton onClick={() => setState('signup')}>{t('getStarted')}</AuthButton>
                        <AuthTextButton onClick={() => setState('signin')}>{t('login')}</AuthTextButton>
                        <AuthTextButton onClick={() => setState('invitationCode')}>
                            {t('invitationCode.open')}
                        </AuthTextButton>
                    </AuthActions>
                </AuthScreen>
            )
        case 'invitationCode':
            return (
                <AuthScreen align="top">
                    <AuthHeader title={t('invitationCode.title')} description={t('invitationCode.description')} />
                    <div style={authStyles.section}>
                        <TextField
                            value={invitationCode}
                            onChange={(e) => {
                                setInvitationCode(e.target.value)
                                setInvitationCodeError(false)
                            }}
                            placeholder="https://concrnt.world/invitation/..."
                        />
                        <Text style={authStyles.status}>{invitationCodeError ? t('invitationCode.invalid') : ''}</Text>
                    </div>
                    <AuthActions fixedBottom>
                        <AuthButton
                            disabled={invitationCode.trim() === ''}
                            onClick={async () => {
                                const ok = await openInvitation(invitationCode.trim()).catch((err) => {
                                    console.error('Failed to open invitation', err)
                                    return false
                                })
                                setInvitationCodeError(!ok)
                            }}
                        >
                            {t('invitationCode.submit')}
                        </AuthButton>
                        <AuthTextButton onClick={() => setState('welcome')}>{t('invitationCode.back')}</AuthTextButton>
                    </AuthActions>
                </AuthScreen>
            )
        case 'missing':
            return (
                <RecoveryView
                    ccid={existingCCID!}
                    accounts={accounts}
                    reload={reload}
                    reregister={() => startReregister('missing')}
                    setDomain={(domain) => {
                        setResolver(domain)
                    }}
                />
            )
        case 'ready':
            return (
                <AuthScreen>
                    <AuthHeader title={t('welcomeBackTitle')} description={t('welcomeBackDescriptionDevice')} />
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
                        {continueError && (
                            <Text
                                style={{
                                    color: '#ff5b5b',
                                    textAlign: 'center',
                                    wordBreak: 'break-all',
                                    whiteSpace: 'pre-line'
                                }}
                            >
                                {t('continueFailed')}
                                {'\n'}
                                {continueError}
                            </Text>
                        )}
                        {domainOffline && (
                            <Text
                                style={{
                                    color: CssVar.uiText,
                                    textAlign: 'center',
                                    wordBreak: 'break-all',
                                    whiteSpace: 'pre-line'
                                }}
                            >
                                {t('serverUnreachable', { domain: domainOffline })}
                            </Text>
                        )}
                        <AuthButton
                            disabled={continuing}
                            onClick={async () => {
                                if (!user || !user.entity) return
                                setContinueError(null)
                                setContinuing(true)
                                try {
                                    const ckid: string = await invoke('create_subkey', { ccid: user.ccid })

                                    const subkeyDoc: Document<any> = {
                                        kind: 'record',
                                        key: semantics.subkey(user.ccid, ckid),
                                        author: user.ccid,
                                        schema: 'https://schema.concrnt.net/subkey.json',
                                        value: {
                                            ckid
                                        },
                                        createdAt: new Date(),
                                        onUpdate: 'retain'
                                    }

                                    const authProvider = new TauriAuthProvider(user.ccid)
                                    const kvs = new InMemoryKVS()

                                    const api = new Api(user.entity.value.domain, authProvider, kvs)

                                    await api.commit(subkeyDoc, user.entity.value.domain, { useMasterkey: true })
                                    console.log('Subkey Registered')

                                    // v1 -> v2 移行対応:
                                    // v2へ自動的に移行されたユーザーのエンティティは proof.type が "none" に
                                    // なっており、このままでは利用を続けられない。マスターキーが使えるこの
                                    // タイミングで concrnt-ecrecover-direct で再コミットして正しい proof を付与する。
                                    try {
                                        const self = await api.getResource<SignedDocument>(semantics.user(user.ccid))
                                        if (self.proof?.type === 'none') {
                                            console.log(
                                                'Entity proof type is "none", re-committing entity with master key...'
                                            )
                                            const entityDoc: Document<Entity> = {
                                                kind: 'entity',
                                                author: user.ccid,
                                                schema: 'https://schema.concrnt.net/entity.json',
                                                value: user.entity.value,
                                                createdAt: new Date()
                                            }
                                            await api.commit(entityDoc, user.entity.value.domain, {
                                                useMasterkey: true
                                            })
                                        }
                                    } catch (err) {
                                        console.error('Failed to migrate entity proof type', err)
                                    }

                                    await invoke('set_domain', { domain: user.entity.value.domain, ccid: user.ccid })

                                    // 起動がネットワークを待たないよう、自分のwell-known/entityをリソースキャッシュへ保存しておく(Client.createが直接読む)
                                    await new Api(
                                        user.entity.value.domain,
                                        new InMemoryAuthProvider(),
                                        getResourceCache(user.ccid)
                                    )
                                        .getEntity(user.ccid, undefined, { cache: 'no-cache' })
                                        .catch(console.error)

                                    reset()
                                    window.location.reload()
                                } catch (err) {
                                    console.error('Failed to continue with account', err)
                                    // 登録サーバーが閉鎖されている等。ariakeに登録情報が残っていても先へ進めないので、
                                    // 同じCCIDで別のサーバーに登録し直す導線を出す
                                    if (err instanceof ServerOfflineError) setDomainOffline(err.host)
                                    setContinueError(err instanceof Error ? err.message : String(err))
                                    setContinuing(false)
                                }
                            }}
                        >
                            {continuing ? t('continuing') : t('continueWithAccount')}
                        </AuthButton>
                        {domainOffline && (
                            <AuthButton
                                variant="outlined"
                                disabled={continuing}
                                onClick={() => startReregister('ready')}
                            >
                                {t('registerWithExistingKey')}
                            </AuthButton>
                        )}
                        <ResetSessionButton
                            ccid={user!.ccid}
                            onDone={async () => {
                                reload()
                            }}
                        >
                            {t('removeAccountFromDevice')}
                        </ResetSessionButton>
                    </AuthActions>
                </AuthScreen>
            )
    }
}

const RecoveryView = (props: {
    reload: () => void
    // 端末にある鍵(同じCCID)のまま別サーバーに新規登録する。
    // この画面に来た時点で鍵は端末にあるので、新しい鍵を生成する導線は置かない(孤児アカウントを作るだけ)
    reregister: () => void
    setDomain?: (domain: string) => void
    ccid: string
    accounts: AccountSummary[]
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
            <AuthHeader title={t('recovery.title')} description={t('recovery.descriptionDevice')} />
            <Text
                variant="caption"
                style={{ color: CssVar.uiText, opacity: 0.6, textAlign: 'center', wordBreak: 'break-all' }}
            >
                {props.ccid}
            </Text>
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
            <StoredAccounts accounts={props.accounts} />
            {found === 'found' ? (
                <AuthActions fixedBottom>
                    <AuthButton onClick={props.reload}>{t('recovery.continue')}</AuthButton>
                </AuthActions>
            ) : found === 'error' ? (
                // 通信失敗時は削除へ誘導しない。既存鍵での登録し直しは非破壊なので、
                // 手入力したサーバーが閉鎖済みのケースの脱出口として出す
                <AuthActions fixedBottom>
                    <AuthButton onClick={props.reregister}>{t('registerWithExistingKey')}</AuthButton>
                </AuthActions>
            ) : (
                <AuthActions fixedBottom>
                    <AuthButton onClick={props.reregister}>{t('registerWithExistingKey')}</AuthButton>
                    <ResetSessionButton
                        ccid={props.ccid}
                        onDone={() => {
                            props.reload()
                        }}
                    >
                        {t('removeAccountFromDevice')}
                    </ResetSessionButton>
                </AuthActions>
            )}
        </AuthScreen>
    )
}

// 端末に保存されているアカウント(鍵)の一覧。非アクティブな行をタップすると切り替えて再起動する。
// 復旧画面では通信が出来ない前提なので、プロフィール取得に依存せずccidで識別できるようにする
const StoredAccounts = (props: { accounts: AccountSummary[] }) => {
    const { t } = useTranslation('', { keyPrefix: 'views.welcome' })
    if (props.accounts.length === 0) return null
    return (
        <div style={authStyles.section}>
            <Text style={{ color: CssVar.uiText }}>{t('storedAccounts')}</Text>
            <Text variant="caption" style={{ color: CssVar.uiText, opacity: 0.6 }}>
                {t('storedAccountsHint')}
            </Text>
            {props.accounts.map((account) => (
                <AccountListItem
                    key={account.ccid}
                    account={account}
                    showCCID
                    onClick={() => {
                        if (account.isActive) return
                        void performAccountSwitch(account.ccid)
                    }}
                />
            ))}
        </div>
    )
}
