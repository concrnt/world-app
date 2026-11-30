export interface KVS {
    set(key: string, value: unknown): Promise<void>
    get<T>(key: string): Promise<KVSEntry<T> | null>
    invalidate(key: string): Promise<void>
    clear(): Promise<void>
}

export interface KVSEntry<T> {
    data: T
    timestamp: number
}
