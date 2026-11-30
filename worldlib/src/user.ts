import type { CCID, Entity, Document } from '@concrnt/client'
import { type FQDN } from '@concrnt/client'
import type { ProfileSchema } from './schemas/'
import type { Client } from './client'
import { semantics } from './semantics'
import { CachedPromise } from './cachedPromise'
import { Schemas } from './schemas'

export class User {
    client: Client
    domain: FQDN
    profile: Partial<ProfileSchema>

    ccid: CCID
    alias?: string

    toJSON() {
        return {
            ccid: this.ccid,
            alias: this.alias,
            domain: this.domain,
            profile: this.profile
        }
    }

    // 両側ともこのユーザーのサーバーが持つ(from=自分のack、to=自分宛のacked)
    stats = new CachedPromise<{ acknowledging: number; acknowledged: number }>(async () => {
        const acknowledging = await this.client.api.requestConcrntApi<Record<string, number>>(
            this.domain,
            'net.concrnt.core.acknowledge-counts',
            {
                from: this.ccid
            }
        )
        const acknowledged = await this.client.api.requestConcrntApi<Record<string, number>>(
            this.domain,
            'net.concrnt.core.acknowledge-counts',
            {
                to: this.ccid
            }
        )
        return {
            acknowledging: acknowledging[Schemas.followAck] ?? 0,
            acknowledged: acknowledged[Schemas.followAck] ?? 0
        }
    })

    constructor(client: Client, domain: FQDN, entity: Document<Entity>, profile?: ProfileSchema) {
        this.client = client
        this.domain = domain
        this.profile = profile || {}
        this.ccid = entity.author
        this.alias = entity.value.alias
    }

    static async load(client: Client, id: CCID, hint?: string): Promise<User> {
        // 失敗はそのまま伝播させる(NotFoundError=存在しない、ServerOfflineError=解決先がオフライン、を
        // 呼び出し側が区別できるようにする。null扱いにしたい場合はclient.getUserを使う)
        const entity = await client.api.getEntity(id, hint)

        const profile = await client.api
            .getDocument<ProfileSchema>(semantics.profile(entity.author, 'main'), entity.value.domain)
            .catch((_e) => {
                // ignore error, profile is optional
                return undefined
            })

        return new User(client, entity.value.domain, entity, profile?.value)
    }
}
