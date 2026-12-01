import type { KVS, KVSEntry } from './interface'

export class IndexedDBKVS implements KVS {
    private dbName: string
    private storeName: string

    constructor(dbName: string, storeName: string) {
        if (!indexedDB) {
            throw new Error('IndexedDB is not supported in this browser')
        }
        this.dbName = dbName
        this.storeName = storeName
    }

    // 接続は使い回す(get/setのたびにopenすると起動時の多数のキャッシュ読みが各々openを払う)。
    // deleteDatabase(ログアウト)は保持中の接続にブロックされるので、versionchangeで手放す
    private dbPromise: Promise<IDBDatabase> | null = null

    private initDB(): Promise<IDBDatabase> {
        if (this.dbPromise) return this.dbPromise
        const opening = new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open(this.dbName, 1)

            request.onupgradeneeded = (event) => {
                const db = (event.target as IDBOpenDBRequest).result
                if (!db.objectStoreNames.contains(this.storeName)) {
                    db.createObjectStore(this.storeName)
                }
            }

            request.onsuccess = (event) => {
                const db = (event.target as IDBOpenDBRequest).result
                db.onversionchange = () => {
                    db.close()
                    if (this.dbPromise === opening) this.dbPromise = null
                }
                db.onclose = () => {
                    if (this.dbPromise === opening) this.dbPromise = null
                }
                resolve(db)
            }

            request.onerror = (event) => {
                if (this.dbPromise === opening) this.dbPromise = null
                reject((event.target as IDBOpenDBRequest).error)
            }
        })
        this.dbPromise = opening
        return opening
    }

    async set(key: string, value: unknown): Promise<void> {
        const db = await this.initDB()
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(this.storeName, 'readwrite')
            const store = transaction.objectStore(this.storeName)
            const request = store.put({ data: value, timestamp: Date.now() }, key)

            request.onsuccess = () => resolve()
            request.onerror = (event) => reject((event.target as IDBRequest).error)
        })
    }

    async get<T>(key: string): Promise<KVSEntry<T> | null> {
        const db = await this.initDB()
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(this.storeName, 'readonly')
            const store = transaction.objectStore(this.storeName)
            const request = store.get(key)

            request.onsuccess = (event) => resolve((event.target as IDBRequest).result as KVSEntry<T> | null)
            request.onerror = (event) => reject((event.target as IDBRequest).error)
        })
    }

    async invalidate(key: string): Promise<void> {
        const db = await this.initDB()
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(this.storeName, 'readwrite')
            const store = transaction.objectStore(this.storeName)
            const request = store.delete(key)

            request.onsuccess = () => resolve()
            request.onerror = (event) => reject((event.target as IDBRequest).error)
        })
    }

    async clear(): Promise<void> {
        const db = await this.initDB()
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(this.storeName, 'readwrite')
            const store = transaction.objectStore(this.storeName)
            const request = store.clear()

            request.onsuccess = () => resolve()
            request.onerror = (event) => reject((event.target as IDBRequest).error)
        })
    }
}
