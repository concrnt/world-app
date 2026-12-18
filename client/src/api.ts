import type { KVS } from './cache'
import type { AuthProvider } from './auth'
import {
    fetchWithTimeout,
    makeUrlSafe,
    parseHexString,
    renderUriTemplate,
    btoa,
    TimeoutError,
    NetworkError
} from './util'
import type { CSID, FQDN, Document, SignedDocument, Entity } from './model'
import { IsCCID, IsCSID } from './model'
import { parseCCURI, splitHint } from './core'
import type { ChunklineItem } from './chunkline'
import type { JwtPayload } from './crypto'
import { CheckJwtIsValid } from './crypto'

export class ServerOfflineError extends Error {
    // 失敗した接続先。UI側はこのホストの復帰を購読して再試行する
    readonly host: string

    constructor(server: string) {
        super(`server ${server} is offline`)
        this.host = server
    }
}

// cache:'cache-only' でKVSに該当エントリが無かった(ネットワークへは出ていない)。
// 起動経路の呼び出し側はこれを初期値で受け、取り直しは裏の再取得(refresh)に任せる
export class CacheMissError extends Error {
    readonly key: string

    constructor(key: string) {
        super(`cache miss: ${key}`)
        this.key = key
    }
}

// サーバーのエラーレスポンスが持つ機械可読コード(errorメッセージ文字列はAPI契約として不安定なため、
// 種別判定は必ずcodeで行う)。サーバー側 internal/domain/errors.go の定数と対
export const ErrorCodeRegistrationNotFound = 'net.concrnt.errors.registration-not-found'

export class NotFoundError extends Error {
    uri: string
    // 404ボディの{"code": "..."}。素の404(プロキシ/旧サーバー/障害)では未設定
    code?: string
    constructor(msg: string, uri: string, code?: string) {
        super(msg)
        this.uri = uri
        this.code = code
    }
}

export class PermissionError extends Error {}

export interface ApiResponse<T> {
    content: T
    status: 'ok' | 'error'
    error: string
    next?: string
    prev?: string
}

// orderby=keyのqueryにだけ現れる、Documentを持たない中間キーのエントリ (CIP-5 §3.2.1)
export interface KeyOnlyItem {
    cckv: string
}

// orderby=keyのqueryの1行。SignedDocumentか中間キー。webのtsconfigはstrictでないため
// `item.document === undefined` では絞り込めず、判別は `'document' in item` で行う
export type QueryItem = SignedDocument | KeyOnlyItem

// query/associations/acknowledgesエンドポイントのページング封筒 (CIP-5 §3.2)。
// prev/nextはソートキーのカーソル文字列(createdAt順なら日時、key順ならcckv)。
// Dateを経由するとms精度に丸まって境界を取りこぼすため、文字列のまま次の
// since/untilへエコーバックする。
export interface QueryResult<T = SignedDocument> {
    items: T[]
    prev: string | null
    next: string | null
}

// query系のキャッシュ指定。true=ネットワーク優先で失敗時のみキャッシュ(オフラインフォールバック)、
// 'swr'=キャッシュがあれば即返して裏で再取得(起動経路向け)、'no-cache'=常にネットワーク(取得結果はKVSへ書く)
export type QueryCacheOption = boolean | 'swr' | 'no-cache' | 'cache-only'

export interface FetchOptions<T> {
    // fallback: ネットワーク優先で、失敗時のみキャッシュを返す(オフラインフォールバック用)
    // cache-only: KVSだけを読む(TTL無視)。無ければCacheMissErrorで、ネットワークへは出ない(起動経路用)
    cache?: 'force-cache' | 'no-cache' | 'best-effort' | 'negative-only' | 'fallback' | 'cache-only'
    expressGetter?: (data: T) => void
    TTL?: number
    negativeTTL?: number
    auth?: 'no-auth'
    timeoutms?: number
}

export interface RepositoryImportResult {
    document?: string
    error?: string
}

// GET /register のレスポンス。metaはサーバー側entity_metas.infoの生JSON(nullは正常な登録済み)
export interface Registration {
    ccid: string
    inviter?: string
    meta: any
}

export interface NotificationSubscription {
    vendorID: string
    owner: string
    schemas: string[]
    prefixes: string[]
    subscription: string
    cdate?: string
    mdate?: string
}

export class Api {
    authProvider: AuthProvider
    cache: KVS
    defaultHost: string = ''
    // 期限切れ後も即キャッシュを返しつつ裏で再取得する(SWR)ため、表示は常に高速なまま。
    // 明示invalidateされないリソースが恒久的にstaleになるのを防ぐ安全弁として有限にしている
    defaultCacheTTL: number = 1000 * 60 * 60 * 24
    negativeCacheTTL: number = 300
    tokens: Record<string, string> = {}
    self: SignedDocument | null = null

    onResourceUpdated?: (id: string) => void

    notifyResourceUpdate(id: string) {
        this.onResourceUpdated?.(id)
    }

    // ホストのオンライン/オフライン遷移時に一度だけ呼ばれる
    onHostOnlineStatusChanged?: (host: string, online: boolean) => void

    // バックオフ状態はプロセス内限定(永続KVSに書くと再起動をまたいで残ってしまう)
    private offlineState = new Map<string, { count: number; since: number }>()
    private onlineProbeMemo = new Map<string, number>()
    // 一斉失敗時(アプリ復帰直後など)に確認プローブを1本にまとめる
    private onlineProbeInFlight = new Map<string, Promise<boolean>>()

    private inFlightRequests = new Map<string, Promise<any>>()

    // 現在オフラインと記録しているホスト一覧。Client生成前(create時のプローブ等)に記録された分を
    // Client側のレジストリへ引き継ぐために使う
    getOfflineHosts(): string[] {
        return Array.from(this.offlineState.keys())
    }

    constructor(host: string, authProvider: AuthProvider, cache: KVS) {
        this.defaultHost = host
        this.cache = cache
        this.authProvider = authProvider
    }

    // useMasterkeyは明示指定のみ(自動フォールバック禁止: アプリのAuthProviderでは
    // マスター鍵署名のたびにbiometrics認証が走る)。kidを省略するとサーバーは
    // issuerをraw keyとして扱い、マスター鍵のecrecoverで検証する
    async signJWT(claim: JwtPayload, opts?: { useMasterkey?: boolean }): Promise<string> {
        const headerJson: Record<string, string> = {
            alg: 'CONCRNT',
            typ: 'JWT'
        }
        if (!opts?.useMasterkey) {
            const ckid = this.authProvider.getCKID()
            headerJson.kid = `cckv://${this.authProvider.getCCID()}/keys/${ckid}`
        }

        const header = JSON.stringify(headerJson)

        const payload = JSON.stringify(claim)

        const body = makeUrlSafe(btoa(header) + '.' + btoa(payload))

        const hexSig = opts?.useMasterkey
            ? await this.authProvider.signMaster(body)
            : (await this.authProvider.signSub(body))[0]

        const r_raw = parseHexString(hexSig.slice(0, 64))
        const s_raw = parseHexString(hexSig.slice(64, 128))
        const v = parseInt(hexSig.slice(128, 130), 16)

        const r_padded = new Uint8Array(32)
        r_padded.set(r_raw, 32 - r_raw.length)
        const s_padded = new Uint8Array(32)
        s_padded.set(s_raw, 32 - s_raw.length)

        const base64Sig = makeUrlSafe(btoa(String.fromCharCode.apply(null, [...r_padded, ...s_padded, v])))

        return body + '.' + base64Sig
    }

    async generateApiToken(remote: string, opts?: { useMasterkey?: boolean }): Promise<string> {
        const token = await this.signJWT(
            {
                aud: remote,
                iss: `cckv://${this.authProvider.getCCID()}@${this.defaultHost}`,
                sub: 'concrnt',
                jti: crypto.randomUUID(),
                iat: Math.floor(new Date().getTime() / 1000).toString(),
                exp: Math.floor((new Date().getTime() + 30 * 60 * 1000) / 1000).toString()
            },
            opts
        )

        this.tokens[opts?.useMasterkey ? `${remote}#master` : remote] = token
        return token
    }

    // 起動直後は同一ホストへのリクエストが一斉に走るため、トークン生成(署名IPC/キーチェーン)を
    // single-flightにして1回にまとめる
    private tokenPromises: Record<string, Promise<string>> = {}

    async getAuthToken(remote: string, opts?: { useMasterkey?: boolean }): Promise<string> {
        const tokenKey = opts?.useMasterkey ? `${remote}#master` : remote
        const token = this.tokens[tokenKey]
        if (token && CheckJwtIsValid(token)) {
            return token
        }
        if (!(tokenKey in this.tokenPromises)) {
            this.tokenPromises[tokenKey] = this.generateApiToken(remote, opts).finally(() => {
                delete this.tokenPromises[tokenKey]
            })
        }
        return await this.tokenPromises[tokenKey]
    }

    async getHeaders(domain: string, opts?: { useMasterkey?: boolean }) {
        return {
            authorization: `Bearer ${await this.getAuthToken(domain, opts)}`
        }
    }

    // バックオフゲートを迂回してホストへ直接プローブする(回復検知用)
    getServerOnlineStatus = async (host: string): Promise<boolean> => {
        const memo = this.onlineProbeMemo.get(host)
        if (memo && Date.now() - memo < 5000) {
            return true
        }

        const inFlight = this.onlineProbeInFlight.get(host)
        if (inFlight) return await inFlight

        const probe = (async (): Promise<boolean> => {
            const startedAt = Date.now()
            try {
                // WebViewのディスクキャッシュが答えると到達確認にならないのでno-store
                const res = await fetchWithTimeout(
                    `https://${host}/.well-known/concrnt`,
                    { headers: { Accept: 'application/json' }, cache: 'no-store' },
                    5000
                )
                if (!res.ok) throw new Error(`fetch failed on transport: ${res.status}`)
                this.onlineProbeMemo.set(host, Date.now())
                this.markHostOnline(host, startedAt)
                return true
            } catch (_err) {
                this.onlineProbeMemo.delete(host)
                this.markHostOffline(host)
                return false
            }
        })().finally(() => {
            this.onlineProbeInFlight.delete(host)
        })
        this.onlineProbeInFlight.set(host, probe)
        return await probe
    }

    private isHostOnline = (host: string): boolean => {
        const entry = this.offlineState.get(host)
        if (entry) {
            // 記録が無いうちはnavigator.onLineがfalseでもリクエストを通す(iOSの復帰直後は一瞬falseになる)。
            // 本当に圏外ならfetchが即失敗してconfirmHostOnlineの確認経路に入る
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                return false
            }
            const age = Date.now() - entry.since
            const threshold = 500 * Math.pow(1.5, Math.min(entry.count, 15))
            if (age < threshold) {
                return false
            }
        }
        return true
    }

    // オフライン記録より前に発行されていたリクエストの成功は復帰の証拠にしない
    // (部分障害で成功と失敗が混在すると、在庫のレスポンスでオンライン/オフラインが高速に振動する)
    private markHostOnline = (host: string, startedAt?: number) => {
        const entry = this.offlineState.get(host)
        if (!entry) return
        if (startedAt !== undefined && startedAt <= entry.since) return
        this.offlineState.delete(host)
        this.onHostOnlineStatusChanged?.(host, true)
    }

    private markHostOffline = (host: string) => {
        // 直近のプローブ成功メモは失敗で無効化する(残すと回復プローブがメモに答えられて実際に叩かない)
        this.onlineProbeMemo.delete(host)
        const prev = this.offlineState.get(host)
        this.offlineState.set(host, { count: (prev?.count ?? 0) + 1, since: Date.now() })
        if (!prev) {
            this.onHostOnlineStatusChanged?.(host, false)
        }
    }

    // 一過性の失敗(iOSのバックグラウンド復帰直後の接続切れ・復帰時に即発火するtimeout等)で
    // 即オフライン扱いにしないための確認。既に記録があれば失敗を積むだけ、無ければwell-knownをプローブする
    // (プローブ失敗はgetServerOnlineStatus側でmarkHostOfflineされる)。戻り値はホストが到達可能か
    private confirmHostOnline = async (host: string): Promise<boolean> => {
        if (this.offlineState.has(host)) {
            this.markHostOffline(host)
            return false
        }
        return await this.getServerOnlineStatus(host)
    }

    async callConcrntApi<T>(host: string, api: string, args: Record<string, string>, init?: RequestInit): Promise<T> {
        const fetchHost = host || this.defaultHost
        const server = await this.getServer(fetchHost)

        const endpoint = renderUriTemplate(server, api, args)

        return this.fetchWithCredential<T>(fetchHost, endpoint, init)
    }

    async fetchWithCredential<T>(
        host: string,
        path: string,
        init: RequestInit = {},
        timeoutms?: number,
        opts?: { useMasterkey?: boolean }
    ): Promise<T> {
        const fetchHost = host || this.defaultHost

        // 署名鍵を持たない(ゲスト等)場合は無認証で通信するのが正常系なので試行もログもしない
        if (opts?.useMasterkey || this.authProvider.canSignSub()) {
            try {
                const authHeaders = await this.getHeaders(fetchHost, opts)
                const headers = new Headers(init.headers)
                for (const [key, value] of Object.entries(authHeaders)) headers.set(key, value)
                init.headers = headers
            } catch (e) {
                // useMasterkey明示時は無認証で送っても意味がないので失敗させる
                if (opts?.useMasterkey) throw e
                console.error('failed to get auth headers', e)
            }
        }

        return this.fetchHost<T>(fetchHost, path, init, timeoutms)
    }

    // Gets
    async fetchHost<T>(host: string, path: string, init: RequestInit = {}, timeoutms?: number): Promise<T> {
        const fetchNetwork = async (): Promise<T> => {
            const fetchHost = host || this.defaultHost
            const url = `https://${fetchHost}${path}`

            if (!this.isHostOnline(fetchHost)) {
                return Promise.reject(new ServerOfflineError(fetchHost))
            }

            const headers = new Headers(init.headers)
            if (!headers.has('Accept')) headers.set('Accept', 'application/json')
            init.headers = headers

            // 一過性の失敗は確認プローブが通れば一度だけ再試行する。GET以外(commit等)は二重送信になるので再試行しない
            const retryable = !init.method || init.method === 'GET'
            let retried = false
            const attempt = (): Promise<T> => {
                const startedAt = Date.now()
                return fetchWithTimeout(url, init, timeoutms)
                    .then(async (res) => {
                        switch (res.status) {
                            case 403:
                                throw new PermissionError(
                                    `fetch failed on transport: ${res.status} ${await res.text()}`
                                )
                            case 404: {
                                const body = await res.text()
                                let code: string | undefined
                                try {
                                    const parsed = JSON.parse(body)
                                    if (typeof parsed?.code === 'string') code = parsed.code
                                } catch {
                                    /* JSONでないボディはコード無し扱い */
                                }
                                throw new NotFoundError(`fetch failed on transport: ${res.status} ${body}`, url, code)
                            }
                            case 502:
                            case 503:
                            case 504:
                                this.markHostOffline(fetchHost)
                                throw new ServerOfflineError(fetchHost)
                        }

                        if (!res.ok) {
                            return await Promise.reject(
                                new Error(`fetch failed on transport: ${res.status} ${await res.text()}`)
                            )
                        }

                        this.markHostOnline(fetchHost, startedAt)

                        // 204(購読解除・カウンターリセット等)は本文が無い
                        if (res.status === 204) return undefined as T
                        return await res.json()
                    })
                    .catch(async (err) => {
                        if (err instanceof ServerOfflineError) {
                            return Promise.reject(err)
                        }

                        if (
                            err instanceof TimeoutError ||
                            err instanceof NetworkError ||
                            ['ENOTFOUND', 'ECONNREFUSED'].includes(err.cause?.code)
                        ) {
                            if (retried) {
                                // 再試行後の失敗はプローブ直後なので確認せずそのまま記録する(ループ防止)
                                this.markHostOffline(fetchHost)
                                return Promise.reject(new ServerOfflineError(fetchHost))
                            }
                            if (!(await this.confirmHostOnline(fetchHost))) {
                                // 到達不能はconfirm側で記録済み
                                return Promise.reject(new ServerOfflineError(fetchHost))
                            }
                            // 到達できるのに失敗した=一過性。再試行できない書き込みは元の失敗を呼び出し側に返す
                            if (!retryable) return Promise.reject(err)
                            retried = true
                            return attempt()
                        }

                        return Promise.reject(err)
                    })
            }

            return attempt()
        }

        return await fetchNetwork()
    }

    async fetchWithCache<T>(
        host: string | undefined,
        path: string,
        cacheKey: string,
        opts?: FetchOptions<T>
    ): Promise<T> {
        let cached: T | null = null
        if (opts?.cache === 'cache-only') {
            // KVSだけを読む。負キャッシュはnullのまま返す(呼び出し側がNotFoundErrorにする)
            const cachedEntry = await this.cache.get<T>(cacheKey)
            if (!cachedEntry) throw new CacheMissError(cacheKey)
            if (cachedEntry.data) opts.expressGetter?.(cachedEntry.data)
            return cachedEntry.data
        }
        if (opts?.cache !== 'no-cache') {
            const cachedEntry = await this.cache.get<T>(cacheKey)
            if (cachedEntry) {
                if (cachedEntry.data) {
                    opts?.expressGetter?.(cachedEntry.data)
                }

                cached = cachedEntry.data

                const age = Date.now() - cachedEntry.timestamp
                if (
                    age <
                    (cachedEntry.data
                        ? (opts?.TTL ?? this.defaultCacheTTL)
                        : (opts?.negativeTTL ?? this.negativeCacheTTL))
                ) {
                    // return cached if TTL is not expired
                    // fallbackモードはネットワーク優先なのでここでは返さない
                    if (opts?.cache !== 'fallback' && !(opts?.cache === 'best-effort' && !cachedEntry.data)) {
                        return cachedEntry.data
                    }
                }
            }
        }
        if (opts?.cache === 'force-cache') throw new Error('cache not found')

        const fetchNetwork = async (): Promise<T> => {
            const fetchHost = host || this.defaultHost
            const url = `https://${fetchHost}${path}`

            if (!this.isHostOnline(fetchHost)) {
                return Promise.reject(new ServerOfflineError(fetchHost))
            }

            if (this.inFlightRequests.has(cacheKey)) {
                return this.inFlightRequests.get(cacheKey)
            }

            // getHeadersのawait中に別callerがすり抜けて同一リクエストが並列発火しないよう、
            // in-flight登録(下のset)までをawaitなしで済ませる
            // 署名鍵を持たない(ゲスト等)場合は無認証で読むのが正常系なので試行もログもしない
            const authHeadersPromise: Promise<Record<string, string>> =
                opts?.auth !== 'no-auth' && this.authProvider.canSignSub()
                    ? this.getHeaders(fetchHost).catch((e) => {
                          console.error('failed to get auth headers', e)
                          return {}
                      })
                    : Promise.resolve({})

            // 一過性の失敗は確認プローブが通れば一度だけ再試行する(常にGET)。
            // 再試行は同じin-flight promiseの中で完結させ、同一キーの並列callerの合流を保つ
            let retried = false
            const req = authHeadersPromise
                .then(async (authHeaders) => {
                    const requestOptions = {
                        method: 'GET',
                        headers: {
                            Accept: 'application/json',
                            ...authHeaders
                        }
                    }
                    const attempt = (): Promise<T> => {
                        const startedAt = Date.now()
                        return fetchWithTimeout(url, requestOptions, opts?.timeoutms)
                            .then(async (res) => {
                                if (res.status === 403) {
                                    return await Promise.reject(new PermissionError(await res.text()))
                                }

                                if ([502, 503, 504].includes(res.status)) {
                                    this.markHostOffline(fetchHost)
                                    return await Promise.reject(new ServerOfflineError(fetchHost))
                                }

                                if (!res.ok) {
                                    if (res.status === 404) {
                                        // 書き込み完了前にin-flightが解除されると後続callerがキャッシュミスして
                                        // 同じリクエストを再発火するためawaitする(成功側も同様)
                                        await this.cache.set(cacheKey, null)
                                        throw new NotFoundError(
                                            `fetch failed on transport: ${res.status} ${await res.text()}`,
                                            url
                                        )
                                    }
                                    return await Promise.reject(
                                        new Error(`fetch failed on transport: ${res.status} ${await res.text()}`)
                                    )
                                }

                                this.markHostOnline(fetchHost, startedAt)

                                const data: T = await res.json()

                                opts?.expressGetter?.(data)
                                if (opts?.cache !== 'negative-only') await this.cache.set(cacheKey, data)

                                return data
                            })
                            .catch(async (err) => {
                                if (err instanceof ServerOfflineError) {
                                    return Promise.reject(err)
                                }

                                if (
                                    err instanceof TimeoutError ||
                                    err instanceof NetworkError ||
                                    ['ENOTFOUND', 'ECONNREFUSED'].includes(err.cause?.code)
                                ) {
                                    if (retried) {
                                        // 再試行後の失敗はプローブ直後なので確認せずそのまま記録する(ループ防止)
                                        this.markHostOffline(fetchHost)
                                        return Promise.reject(new ServerOfflineError(fetchHost))
                                    }
                                    if (!(await this.confirmHostOnline(fetchHost))) {
                                        // 到達不能はconfirm側で記録済み
                                        return Promise.reject(new ServerOfflineError(fetchHost))
                                    }
                                    retried = true
                                    return attempt()
                                }

                                return Promise.reject(err)
                            })
                    }
                    return await attempt()
                })
                .finally(() => {
                    this.inFlightRequests.delete(cacheKey)
                })

            this.inFlightRequests.set(cacheKey, req)

            return req
        }

        if (opts?.cache === 'fallback') {
            return await fetchNetwork().catch((err) => {
                if (cached) return cached
                throw err
            })
        }

        if (cached) {
            // swr
            fetchNetwork().catch(() => {}) // バックグラウンド更新の失敗はunhandledrejectionにしない
            return cached
        }

        return await fetchNetwork()
    }

    async getServer(remote: FQDN, opts?: FetchOptions<Server>): Promise<Server> {
        const cacheKey = `domain:${remote}`
        const path = '/.well-known/concrnt'
        const data = await this.fetchWithCache<Server>(remote, path, cacheKey, { ...opts, auth: 'no-auth' })
        if (!data) throw new NotFoundError(`domain ${remote} not found`, `https://${remote}${path}`)
        return data
    }

    async getServerByCSID(csid: CSID, hint?: string, opts?: FetchOptions<Server>): Promise<Server> {
        const uri = hint ? `cckv://${csid}@${hint}` : `cckv://${csid}`

        const myServer = await this.getServer(this.defaultHost, this.cacheOnlyOpts(opts))

        const endpoint = renderUriTemplate(myServer, 'net.concrnt.core.resolve', {
            uri: uri,
            owner: csid
        })

        return this.fetchWithCache<Server>(this.defaultHost, endpoint, uri, { ...opts })
    }

    // cache-onlyの取得は、その前段の解決(entity・well-known)もネットワークへ出さない
    private cacheOnlyOpts<T>(opts?: FetchOptions<T>): { cache: 'cache-only' } | undefined {
        return opts?.cache === 'cache-only' ? { cache: 'cache-only' } : undefined
    }

    async getEntity(ccid: string, hint?: string, opts?: FetchOptions<SignedDocument>): Promise<Document<Entity>> {
        if (ccid.startsWith('cckv://')) {
            ccid = ccid.replace('cckv://', '').split('/')[0]
        }

        // タイムラインURIのhostname等からCCID/CSIDがhintとして紛れ込むことがあるが、
        // hintはFQDNでないとサーバー側の解決が必ず失敗するので捨てる
        if (hint && (IsCCID(hint) || IsCSID(hint))) hint = undefined

        const uri = hint ? `cckv://${ccid}@${hint}` : `cckv://${ccid}`

        const server = await this.getServer(this.defaultHost, this.cacheOnlyOpts(opts))

        const endpoint = renderUriTemplate(server, 'net.concrnt.core.resolve', {
            uri: uri,
            owner: ccid
        })

        const sd = await this.fetchWithCache<SignedDocument>(this.defaultHost, endpoint, uri, { ...opts })
        // 負キャッシュ(404の記憶)にヒットするとfetchWithCacheはnullを返す。
        // ネットワーク経由の404と同じ型のエラーにしないと、呼び出し側のNotFoundErrorハンドリングが機能しない
        if (!sd) {
            throw new NotFoundError(`fetch failed on negative cache: ${uri}`, uri)
        }

        // hint付きで解決できたentityはhintなしの経路(URL直アクセス等)でも引けるようミラーする
        if (hint) {
            await this.cache.set(`cckv://${ccid}`, sd)
        }

        const document: Document<Entity> = JSON.parse(sd.document)
        if (!document.kind) document.kind = 'entity'
        return document
    }

    async getDocument<T>(uri: string, domain?: string, opts?: FetchOptions<SignedDocument>): Promise<Document<T>> {
        const sd = await this.getResource<SignedDocument>(uri, domain, opts)
        // 負キャッシュ(404の記憶)にヒットするとgetResourceはnullを返す。
        // ネットワーク経由の404と同じ型のエラーにしないと、呼び出し側のNotFoundErrorハンドリングが機能しない
        if (!sd) {
            throw new NotFoundError(`fetch failed on negative cache: ${uri}`, uri)
        }
        const document: Document<T> = JSON.parse(sd.document)

        const legacy = document as any
        if ('signer' in legacy) {
            document.author = legacy.signer
            document.value = legacy.body
        }

        if (!document.kind) {
            if (document.schema === 'https://schema.concrnt.net/entity.json') document.kind = 'entity'
            else if (document.schema === 'https://schema.concrnt.net/delete.json') document.kind = 'delete'
            else if (document.schema === 'https://schema.concrnt.net/acknowledge.json') document.kind = 'ack'
            else if (document.schema === 'https://schema.concrnt.net/unacknowledge.json') document.kind = 'unack'
            else if (document.associate) document.kind = 'association'
            else document.kind = 'record'
        }

        return document
    }

    // owner(CCID/CSID/FQDN)からリソースの所在ドメインを解決する
    async resolveDomain(owner: string, hint?: string, opts?: { cache: 'cache-only' }): Promise<FQDN> {
        if (hint && (IsCCID(hint) || IsCSID(hint))) hint = undefined
        let fqdn = owner
        if (IsCCID(fqdn)) {
            const entity = await this.getEntity(owner, hint, opts)
            fqdn = entity.value.domain
        }
        if (IsCSID(fqdn)) {
            const server = await this.getServerByCSID(owner, hint, opts)
            fqdn = server.domain
        }
        return fqdn
    }

    async getResource<T>(uri: string, hint?: string, opts?: FetchOptions<T>): Promise<T> {
        const [bare, embedded] = splitHint(uri)
        uri = bare
        hint ??= embedded

        const parsed = URL.parse(uri)
        if (!parsed) {
            throw new Error(`invalid URI: ${uri}`)
        }
        const owner = parsed.host
        const key = parsed.pathname

        const fqdn = await this.resolveDomain(owner, hint, this.cacheOnlyOpts(opts))

        const server = await this.getServer(fqdn, this.cacheOnlyOpts(opts))

        const endpoint = renderUriTemplate(server, 'net.concrnt.core.resolve', {
            uri: uri,
            owner: owner,
            key: key.replace(/^\/+|\/+$/g, '')
        })

        const resource = this.fetchWithCache<T>(fqdn, endpoint, uri, opts ?? {})

        return resource
    }

    // net.concrnt.associations
    async getAssociations(
        uri: string,
        query: {
            schema?: string
            variant?: string
            author?: string
            since?: Date | string
            until?: Date | string
            limit?: string | number
            order?: string
        },
        hint?: string
    ): Promise<QueryResult> {
        const [bare, embedded] = splitHint(uri)
        uri = bare
        hint ??= embedded

        const parsed = new URL(uri)
        const owner = parsed.host

        const fqdn = await this.resolveDomain(owner, hint)

        const server = await this.getServer(fqdn)

        const endpoint = renderUriTemplate(server, 'net.concrnt.core.associations', {
            ...query,
            uri: uri,
            since: query.since instanceof Date ? query.since.toISOString() : query.since,
            until: query.until instanceof Date ? query.until.toISOString() : query.until
        })

        return await this.fetchWithCredential<QueryResult>(fqdn, endpoint, {})
    }

    // 全ページを順に辿ってAssociationを全件取得する
    async getAssociationsAll(
        uri: string,
        query: {
            schema?: string
            variant?: string
            author?: string
        },
        hint?: string
    ): Promise<SignedDocument[]> {
        const collected = new Map<string, SignedDocument>()
        let cursor: string | undefined
        while (true) {
            const page = await this.getAssociations(uri, { ...query, limit: 100, until: cursor }, hint)
            for (const sd of page.items) collected.set(sd.ccfs, sd)
            if (!page.next || page.next === cursor) break
            cursor = page.next
        }
        return Array.from(collected.values())
    }

    // net.concrnt.association-counts
    async getAssociationCounts(uri: string, schema?: string, hint?: string): Promise<Record<string, number>> {
        const [bare, embedded] = splitHint(uri)
        uri = bare
        hint ??= embedded

        const parsed = new URL(uri)
        const owner = parsed.host

        const fqdn = await this.resolveDomain(owner, hint)

        const server = await this.getServer(fqdn)

        const endpoint = renderUriTemplate(server, 'net.concrnt.core.association-counts', {
            uri: uri,
            schema: schema
        })

        return await this.fetchWithCredential<Record<string, number>>(fqdn, endpoint, {})
    }

    // orderby=keyはparent直下をcckv順に列挙し、Documentを持たない中間キーも
    // {cckv}だけの行として返す (CIP-5 §3.2.1)。その場合のsince/untilはcckv文字列
    async query(
        query: {
            parent: string
            prefix?: undefined
            schema?: string
            since?: string
            until?: string
            limit?: string | number
            order?: string
            orderby: 'key'
        },
        domain?: string,
        opts?: { cache?: QueryCacheOption }
    ): Promise<QueryResult<QueryItem>>
    async query(
        query: {
            prefix?: string
            parent?: string
            schema?: string
            since?: Date | string
            until?: Date | string
            limit?: string | number
            order?: string
            orderby?: 'createdAt'
        },
        domain?: string,
        opts?: { cache?: QueryCacheOption }
    ): Promise<QueryResult>
    async query(
        query: {
            prefix?: string
            parent?: string
            schema?: string
            since?: Date | string
            until?: Date | string
            limit?: string | number
            order?: string
            orderby?: 'createdAt' | 'key'
        },
        domain?: string,
        opts?: { cache?: QueryCacheOption }
    ): Promise<QueryResult<QueryItem>> {
        let fqdn = domain
        const key = query.prefix ?? query.parent
        if (!key) {
            throw new Error('prefix or parent is required')
        }
        const cacheOnly = opts?.cache === 'cache-only' ? { cache: 'cache-only' as const } : undefined
        if (!fqdn) {
            const parsed = new URL(key)
            fqdn = await this.resolveDomain(parsed.host, undefined, cacheOnly)
        }

        if (!fqdn) {
            throw new Error('cannot determine server from query')
        }

        const server = await this.getServer(fqdn, cacheOnly)

        const endpoint = renderUriTemplate(server, 'net.concrnt.core.query', {
            prefix: query.prefix,
            parent: query.parent,
            schema: query.schema,
            since: query.since instanceof Date ? query.since.toISOString() : query.since,
            until: query.until instanceof Date ? query.until.toISOString() : query.until,
            limit: query.limit,
            order: query.order,
            orderby: query.orderby
        })

        // ページング付きクエリはキャッシュキーが安定しないため対象外
        if (opts?.cache && !query.since && !query.until) {
            // v2: レスポンスが封筒形式になったため旧素配列キャッシュと分離
            const cacheKey = `query2:${fqdn}:${key}:${query.schema ?? ''}:${query.order ?? ''}:${query.limit ?? ''}:${query.orderby ?? ''}`
            const mode =
                opts.cache === true
                    ? 'fallback'
                    : opts.cache === 'swr'
                      ? undefined
                      : opts.cache === 'cache-only'
                        ? 'cache-only'
                        : 'no-cache'
            return await this.fetchWithCache<QueryResult<QueryItem>>(fqdn, endpoint, cacheKey, { cache: mode })
        }

        if (opts?.cache === 'cache-only') {
            // ページング付き(2ページ目以降)はキャッシュ対象外。ネットワークへ出ずに欠落として返す
            // (queryAllは取得済みの1ページ目を返す)
            throw new CacheMissError(`${key}:${String(query.since ?? query.until)}`)
        }

        const resource = this.fetchWithCredential<QueryResult<QueryItem>>(fqdn, endpoint, {})

        return resource
    }

    // 全ページを順に辿って全件取得する。2ページ目以降の失敗は取得済み分を返す
    // (1ページ目のキャッシュフォールバックによるオフライン動作を保つため)。
    // createdAt順専用: ccfsで重複排除するため、ccfsを持たない中間キー行が混ざる
    // orderby=keyには使えない(その場合はqueryをnextで直接辿る)
    async queryAll(
        query: {
            prefix?: string
            parent?: string
            schema?: string
            order?: string
        },
        domain?: string,
        opts?: { cache?: QueryCacheOption }
    ): Promise<SignedDocument[]> {
        const collected = new Map<string, SignedDocument>()
        let cursor: string | undefined
        while (true) {
            const window = query.order === 'asc' ? { since: cursor } : { until: cursor }
            const page = await this.query({ ...query, limit: 100, ...window }, domain, opts).catch((err) => {
                if (collected.size === 0) throw err
                return null
            })
            if (page === null) break
            for (const sd of page.items) collected.set(sd.ccfs, sd)
            if (!page.next || page.next === cursor) break
            cursor = page.next
        }
        return Array.from(collected.values())
    }

    async requestConcrntApi<T>(
        host: string,
        api: string,
        params?: Record<string, string>,
        init?: RequestInit
    ): Promise<T> {
        const server = await this.getServer(host)
        const template = renderUriTemplate(server, api, params ?? {})
        return this.fetchHost<T>(host, template, init)
    }

    async commit<T>(document: Document<T>, domain?: string, opts?: { useMasterkey: boolean }): Promise<SignedDocument> {
        const docString = JSON.stringify(document)
        let signedDoc: Partial<SignedDocument> | undefined

        let references = undefined
        const ccid = this.authProvider.getCCID()
        if (!this.self) {
            this.self = await this.getResource<SignedDocument>(`cckv://${ccid}`)
            console.log('fetched self document for reference resolution', this.self)
        }
        references = this.self ? { [`cckv://${ccid}`]: this.self } : undefined

        if (document.schema === 'https://schema.concrnt.net/reference.json') {
            const ref = document.value as unknown as { href: string }
            if (ref.href.startsWith('cckv://') || ref.href.startsWith('ccfs://')) {
                const target = await this.getResource<SignedDocument>(ref.href)
                references = {
                    ...references,
                    [ref.href]: target
                }
            }
        }

        if (opts?.useMasterkey) {
            signedDoc = {
                document: docString,
                proof: {
                    type: 'concrnt-ecrecover-direct',
                    signature: await this.authProvider.signMaster(docString)
                },
                references
            }
        } else {
            const [signature, keyid] = await this.authProvider.signSub(docString)
            signedDoc = {
                document: docString,
                proof: {
                    type: 'concrnt-ecrecover-subkey',
                    signature: signature,
                    key: `cckv://${this.authProvider.getCCID()}/keys/${keyid}`
                },
                references
            }
        }

        const fetchHost = domain ?? this.defaultHost
        const server = await this.getServer(fetchHost)
        const endpoint = renderUriTemplate(server, 'net.concrnt.core.commit', {})

        const result = this.fetchHost<SignedDocument>(fetchHost, endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(signedDoc)
        })
            .then((sd) => {
                if (document.key) void this.cache.invalidate(document.key)
                return sd
            })
            .catch((error) => {
                console.error('Error committing:', error)
                throw error
            })

        return result
    }

    async delete(uri: string, domain?: string): Promise<void> {
        // 削除対象のauthoritativeサーバーは対象URIオーナーのサーバー。
        // 非authoritativeサーバーに送るとReferences不一致でno-op(200)になり何も消えないため、
        // domain未指定ならオーナーのドメインを解決して直接送る。解決失敗時はホームサーバーに送る
        if (!domain) {
            try {
                const target = parseCCURI(uri.replace(/\/?\*$/, ''))
                domain = await this.resolveDomain(target.owner, target.hint)
            } catch (e) {
                console.error('Failed to resolve delete target owner domain:', e)
            }
        }

        const documentObj: Document<string> = {
            kind: 'delete',
            author: this.authProvider.getCCID(),
            schema: 'https://schema.concrnt.net/delete.json',
            value: uri,
            createdAt: new Date()
        }

        await this.commit(documentObj, domain)
        // deleteドキュメントにはkeyが無いのでcommit側のinvalidateは効かない。
        // range記法(末尾の* / /*)は素のキーに落としてから無効化する
        void this.cache.invalidate(uri.replace(/\/?\*$/, ''))
    }

    // ---

    // net.concrnt.world.repository (GET)
    // 自分の全commitをNDJSON(1行=SignedDocument, 時系列昇順)で取得する。
    // fetchHostはJSONパース前提なのでここは生fetchでテキストのまま返す
    async dumpRepository(host?: string): Promise<string> {
        const fetchHost = host || this.defaultHost
        const server = await this.getServer(fetchHost)
        const endpoint = renderUriTemplate(server, 'net.concrnt.world.repository', {})
        const authHeaders = await this.getHeaders(fetchHost)
        const res = await fetch(`https://${fetchHost}${endpoint}`, { headers: authHeaders })
        if (!res.ok) {
            throw new Error(`fetch failed on transport: ${res.status} ${await res.text()}`)
        }
        return await res.text()
    }

    // net.concrnt.world.repository (POST)
    // NDJSONをインポートする。レスポンスには失敗した行だけが返る
    async importRepository(
        jsonl: string,
        host?: string,
        opts?: { useMasterkey?: boolean }
    ): Promise<RepositoryImportResult[]> {
        const fetchHost = host || this.defaultHost
        const server = await this.getServer(fetchHost)
        const endpoint = renderUriTemplate(server, 'net.concrnt.world.repository', {})
        return await this.fetchWithCredential<RepositoryImportResult[]>(
            fetchHost,
            endpoint,
            {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain' },
                body: jsonl
            },
            60 * 1000,
            opts
        )
    }

    // net.concrnt.world.register (GET)
    // 自分(requester)の登録情報(entity meta)を取得する。本人認証必須。
    // 未登録(entity metaなし)はNotFoundError(code=ErrorCodeRegistrationNotFound)がthrowされる。
    // このcodeを持つ404だけが「このサーバーに登録が無い」ことの確定シグナルであり、
    // 素の404(プロキシ/旧サーバー/障害)や403(認証不成立・entityなし)とは区別できる
    async getRegistration(host?: string, opts?: { useMasterkey?: boolean }): Promise<Registration> {
        const fetchHost = host || this.defaultHost
        const server = await this.getServer(fetchHost)
        const endpoint = renderUriTemplate(server, 'net.concrnt.world.register', {})
        const resp = await this.fetchWithCredential<ApiResponse<Registration>>(fetchHost, endpoint, {}, undefined, opts)
        return resp.content
    }

    // net.concrnt.world.register (PUT)
    // 自分(requester)の登録情報のmetaを更新する。本人認証必須。
    // metaは生JSONの全置換で、inviterはサーバー側で不変(送っても無視される)。
    // 未登録はGET同様NotFoundError(code=ErrorCodeRegistrationNotFound)
    async updateRegistration(meta: any, host?: string): Promise<void> {
        const fetchHost = host || this.defaultHost
        await this.callConcrntApi(
            fetchHost,
            'net.concrnt.world.register',
            {},
            {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ meta })
            }
        )
    }

    // net.concrnt.world.register (DELETE)
    // このサーバー上の登録(entity meta)を即時解除し、自分が単独ownerの
    // commitをサーバー側でGC候補にする(実データはgc-commitlog実行時に消える)。
    // アカウント削除と引っ越し後の後始末の両方で使う統一動作で、未登録でも成功する(冪等)
    async unregister(host?: string): Promise<void> {
        const fetchHost = host || this.defaultHost
        await this.callConcrntApi(fetchHost, 'net.concrnt.world.register', {}, { method: 'DELETE' })
    }

    // ---

    async getTimelineRecent(timelines: string[], host?: string): Promise<ChunklineItem[]> {
        return this.getTimelineRanged(timelines, {}, host)
    }

    async getTimelineRanged(
        timelines: string[],
        param: { until?: Date; since?: Date; limit?: number },
        host?: string
    ): Promise<ChunklineItem[]> {
        const server = await this.getServer(host ?? this.defaultHost)
        const endpoint = renderUriTemplate(server, 'net.concrnt.world.timeline.recent', {
            uris: timelines.join(','),
            since: param.since ? Math.floor(param.since.getTime()).toString() : undefined,
            until: param.until ? Math.ceil(param.until.getTime()).toString() : undefined,
            limit: param.limit?.toString()
        })

        const resp = await this.fetchWithCredential<ChunklineItem[]>(host ?? this.defaultHost, endpoint)
        return resp.map((item) => ({ ...item, timestamp: new Date(item.timestamp) }))
    }

    // ---

    async subscribeNotification(
        owner: string,
        vendorID: string,
        sub: { schemas: string[]; prefixes: string[]; subscription: string },
        host?: string
    ): Promise<NotificationSubscription> {
        const fetchHost = host ?? this.defaultHost
        const resp = await this.callConcrntApi<ApiResponse<NotificationSubscription>>(
            fetchHost,
            'net.concrnt.world.subscribe',
            { owner, vendor_id: vendorID },
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ vendorID, owner, ...sub })
            }
        )
        return resp.content
    }

    async getNotificationSubscription(
        owner: string,
        vendorID: string,
        host?: string
    ): Promise<NotificationSubscription> {
        const fetchHost = host ?? this.defaultHost
        const resp = await this.callConcrntApi<ApiResponse<NotificationSubscription>>(
            fetchHost,
            'net.concrnt.world.subscribe',
            { owner, vendor_id: vendorID }
        )
        return resp.content
    }

    async deleteNotificationSubscription(owner: string, vendorID: string, host?: string): Promise<void> {
        const fetchHost = host ?? this.defaultHost
        await this.callConcrntApi<ApiResponse<NotificationSubscription>>(
            fetchHost,
            'net.concrnt.world.subscribe',
            { owner, vendor_id: vendorID },
            { method: 'DELETE' }
        )
    }

    // 未読カウンター: 配送ごとにサーバーが加算し、通知画面を開いたらリセットする愚直方式。
    // 旧サーバーはエンドポイントを広告しないので、その場合はundefined(=機能なし)を返す。
    async getNotificationCounter(owner: string, vendorID: string, host?: string): Promise<number | undefined> {
        const fetchHost = host ?? this.defaultHost
        const server = await this.getServer(fetchHost)
        if (!server.endpoints['net.concrnt.world.subscribe.counter']) return undefined
        const resp = await this.callConcrntApi<ApiResponse<{ count: number }>>(
            fetchHost,
            'net.concrnt.world.subscribe.counter',
            { owner, vendor_id: vendorID }
        )
        return resp.content.count
    }

    async resetNotificationCounter(owner: string, vendorID: string, host?: string): Promise<void> {
        const fetchHost = host ?? this.defaultHost
        const server = await this.getServer(fetchHost)
        if (!server.endpoints['net.concrnt.world.subscribe.counter']) return
        await this.callConcrntApi<ApiResponse<unknown>>(
            fetchHost,
            'net.concrnt.world.subscribe.counter',
            { owner, vendor_id: vendorID },
            { method: 'DELETE' }
        )
    }
}

export interface Server {
    version: string
    domain: string
    csid: CSID
    layer: string
    meta?: any
    endpoints: Record<string, string>
}
