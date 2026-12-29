// -- core --
export type FQDN = string

export type CCID = string
export const IsCCID = (str: string): boolean => {
    return str.startsWith('con1') && !str.includes('.') && str.length === 42
}

export type CSID = string
export const IsCSID = (str: string): boolean => {
    return str.startsWith('ccs1') && !str.includes('.') && str.length === 42
}

export type CKID = string
export const IsCKID = (str: string): boolean => {
    return str.startsWith('cck1') && !str.includes('.') && str.length === 42
}

export type DocumentKind = 'entity' | 'record' | 'association' | 'delete' | 'ack' | 'unack' | 'acked' | 'unacked'

export interface Document<T> {
    kind: DocumentKind
    key?: string
    schema: string
    value: T
    author: string
    createdAt: Date
    distributes?: string[]

    associate?: string
    associationVariant?: string

    policy?: Policy

    onUpdate?: 'forget' | 'retain'
}

export interface Policy {
    entries: PolicyEntry[]
}

export interface PolicyEntry {
    url: string
    key?: string
    params?: any
    defaults?: Record<string, string>
}

export interface Proof {
    type: string
    signature: string
    key?: string
    href?: string
    // document-direct (CIP-10 §5.2): the original signed ack/unack an
    // acked/unacked document derives from
    document?: string
    proof?: Proof
}

export interface SignedDocument {
    cckv: string
    ccfs: string
    document: string
    proof: Proof
    references?: Record<string, SignedDocument>
}

export interface Entity {
    domain: string
    alias: string
    alias_proof_type: string
}

export interface Acknowledge {
    context: string
}

export interface RealtimeEvent {
    type: string
    uri: string
    source: string
    documents: Record<string, SignedDocument>
}
