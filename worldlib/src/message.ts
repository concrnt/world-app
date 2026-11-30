import type { Document, SignedDocument } from '@concrnt/client'
import { Schemas } from './schemas'
import type { LikeAssociationSchema, ProfileSchema, ReactionAssociationSchema } from './schemas/'
import { User } from './user'
import type { Client } from './client'
import { Association } from './association'
import { semantics } from './semantics'

// サブプロフィールで行動している時だけprofileURIを明示する(未指定=main)
const profileURIOf = (client: Client): string | undefined =>
    client.currentProfile && client.currentProfile !== 'main'
        ? semantics.profile(client.ccid, client.currentProfile)
        : undefined

export class Message<T> implements Document<T> {
    uri: string
    kind: 'record'
    key?: string
    schema: string
    value: T
    author: string
    createdAt: Date
    distributes?: string[]
    associate?: string

    hint?: string

    authorUser?: User

    associations: Array<Association<any>> = []
    ownAssociations: Array<Association<any>> = []

    associationCounts?: Record<string, number>
    reactionCounts?: Record<string, number>

    associationTarget?: Message<any> | null

    authorProfileName: string | null = null
    authorProfile: ProfileSchema = {
        username: 'Anonymous'
    }
    // profileOverride.avatarでアイコンが差し替えられた投稿(discord-bridge等の代理投稿)だけ、差し替え前の
    // 作者プロフィール(サービスアカウント自身のmain/サブプロフィール)を保持する。アイコン右下のバッジ表示用
    authorOriginalProfile?: ProfileSchema

    toJSON(): Document<T> & { uri: string } {
        return {
            uri: this.uri,
            kind: this.kind,
            key: this.key,
            schema: this.schema,
            value: this.value,
            author: this.author,
            createdAt: this.createdAt,
            distributes: this.distributes,
            associate: this.associate
        }
    }

    constructor(uri: string, document: Document<T>) {
        this.uri = uri
        this.kind = 'record'
        this.key = document.key
        this.schema = document.schema
        this.value = document.value
        this.author = document.author
        this.createdAt = new Date(document.createdAt)
        this.distributes = document.distributes
        this.associate = document.associate
    }

    static async load<T>(client: Client, uri: string, hint?: string): Promise<Message<T> | null> {
        const res = await client.api.getDocument<T>(uri, hint)
        if (!res) {
            return null
        }
        const message = new Message<T>(uri, res)
        message.hint = hint
        message.authorUser = await User.load(client, message.author, hint).catch(() => undefined)
        if (message.authorUser?.profile) {
            message.authorProfile = { ...message.authorProfile, ...message.authorUser.profile }
        }
        // author本人が所有するリソース(プロフィール・association)は本人のホームドメインが最良のhint
        const authorHint = message.authorUser?.domain ?? hint

        const key = message.key
        //  `cckv://${owner}/concrnt.world/profiles/${profile}/posts/${postId}`,
        // associationはkeyを持たないので、行為者が明示したprofileURI(未指定=main)から拾う
        //  `cckv://${owner}/concrnt.world/profiles/${profile}`(author本人のものだけ信用する)
        const profileName =
            key?.split('/')[5] ?? semantics.profileNameFromURI(message.author, (res.value as any)?.profileURI)
        if (profileName) {
            message.authorProfileName = profileName
        }

        // authorHintが決まった後の取得は互いに独立なので並列に発行する
        // (association/countsはキャッシュされない常時ネットワークなので、直列だと投稿1件に3往復かかる)
        const [profile, ownAssociations, associationCounts, reactionCounts, associationTarget] = await Promise.all([
            profileName
                ? client.api
                      .getDocument<ProfileSchema>(semantics.profile(message.author, profileName), authorHint)
                      .then((res) => res.value)
                      .catch(() => undefined)
                : undefined,
            client.ccid
                ? client.api
                      .getAssociationsAll(uri, { author: client.ccid }, authorHint)
                      .then((sds) => sds.map((sd) => Association.fromSignedDocument(sd)))
                : [],
            client.api.getAssociationCounts(uri, undefined, authorHint),
            client.api.getAssociationCounts(uri, Schemas.reactionAssociation, authorHint),
            res.associate ? Message.load<any>(client, res.associate, hint).catch(() => undefined) : undefined
        ])

        if (profile) {
            message.authorProfile = profile
        }
        if ((res.value as any).profileOverride) {
            const override = (res.value as any).profileOverride
            if (override.avatar) {
                message.authorOriginalProfile = { ...message.authorProfile }
                message.authorProfile.avatar = override.avatar
            }
            if (override.username) {
                message.authorProfile.username = override.username
            }
        }

        message.ownAssociations = ownAssociations
        message.associationCounts = associationCounts
        message.reactionCounts = reactionCounts
        if (res.associate) {
            message.associationTarget = associationTarget
        }

        return message
    }

    async favorite(client: Client): Promise<SignedDocument> {
        const authorDomain = await client.api.getEntity(this.author, this.hint).then((user) => user?.value.domain)
        console.log('fav author domain', authorDomain)

        const distributes = [
            semantics.activityTimeline(client.ccid, client.currentProfile),
            semantics.notificationTimeline(this.author, this.authorProfileName || 'main')
        ]

        const document: Document<LikeAssociationSchema> = {
            kind: 'association',
            author: client.ccid,
            schema: Schemas.likeAssociation,
            associate: this.uri,
            value: {
                profileURI: profileURIOf(client)
            },
            distributes,
            createdAt: new Date()
        }

        return client.api.commit(document, authorDomain)
    }

    async reaction(client: Client, shortcode: string, imageUrl: string): Promise<SignedDocument> {
        const authorDomain = await client.api.getEntity(this.author, this.hint).then((user) => user?.value.domain)

        const distributes = [
            semantics.activityTimeline(client.ccid, client.currentProfile),
            semantics.notificationTimeline(this.author, this.authorProfileName || 'main')
        ]

        const document: Document<ReactionAssociationSchema> = {
            kind: 'association',
            author: client.ccid,
            schema: Schemas.reactionAssociation,
            associate: this.uri,
            associationVariant: imageUrl,
            value: {
                shortcode,
                imageUrl,
                profileURI: profileURIOf(client)
            },
            distributes,
            createdAt: new Date()
        }

        return client.api.commit(document, authorDomain)
    }
}
