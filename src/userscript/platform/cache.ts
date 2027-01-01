const DB_NAME = "read-frog-lite-cache"
const DB_VERSION = 1
const STORE_NAME = "translations"
const MAX_MEMORY_ENTRIES = 2000
const MAX_DB_ENTRIES = 10_000
const TTL_MS = 14 * 24 * 60 * 60 * 1000

interface CacheRecord {
  k: string
  v: string
  t: number
}

export class UserscriptTranslationCache {
  private memory = new Map<string, string>()
  private dbPromise: Promise<IDBDatabase | null> | null = null
  private writesSincePrune = 0

  getMemoryCount(): number {
    return this.memory.size
  }

  getSync(key: string): string | undefined {
    const value = this.memory.get(key)
    if (value === undefined) return undefined
    // Refresh LRU order.
    this.memory.delete(key)
    this.memory.set(key, value)
    return value
  }

  private setMemory(key: string, value: string) {
    if (this.memory.has(key)) {
      this.memory.delete(key)
    } else if (this.memory.size >= MAX_MEMORY_ENTRIES) {
      const oldest = this.memory.keys().next().value
      if (oldest !== undefined) this.memory.delete(oldest)
    }
    this.memory.set(key, value)
  }

  private openDb(): Promise<IDBDatabase | null> {
    if (this.dbPromise) return this.dbPromise
    if (typeof indexedDB === "undefined") {
      this.dbPromise = Promise.resolve(null)
      return this.dbPromise
    }

    this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = () => {
          const db = req.result
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: "k" })
            store.createIndex("t", "t", { unique: false })
          }
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => resolve(null)
        req.onblocked = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
    return this.dbPromise
  }

  async getMany(keys: string[]): Promise<Map<string, string>> {
    const hits = new Map<string, string>()
    const misses: string[] = []

    for (const key of keys) {
      const value = this.getSync(key)
      if (value !== undefined) {
        hits.set(key, value)
      } else {
        misses.push(key)
      }
    }

    if (misses.length === 0) return hits
    const db = await this.openDb()
    if (!db) return hits

    const now = Date.now()
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly")
        const store = tx.objectStore(STORE_NAME)
        for (const key of misses) {
          const req = store.get(key)
          req.onsuccess = () => {
            const record = req.result as CacheRecord | undefined
            if (record && now - record.t <= TTL_MS && record.v) {
              hits.set(key, record.v)
              this.setMemory(key, record.v)
            }
          }
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
        tx.onabort = () => resolve()
      } catch {
        resolve()
      }
    })

    return hits
  }

  async setMany(entries: Array<[string, string]>): Promise<void> {
    if (entries.length === 0) return
    const now = Date.now()
    for (const [key, value] of entries) {
      if (value) this.setMemory(key, value)
    }

    const db = await this.openDb()
    if (!db) return

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite")
        const store = tx.objectStore(STORE_NAME)
        for (const [key, value] of entries) {
          if (!value) continue
          store.put({ k: key, v: value, t: now } satisfies CacheRecord)
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
        tx.onabort = () => resolve()
      } catch {
        resolve()
      }
    })

    this.writesSincePrune += entries.length
    if (this.writesSincePrune >= 200) {
      this.writesSincePrune = 0
      void this.prune(db)
    }
  }

  private async prune(db: IDBDatabase): Promise<void> {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite")
        const store = tx.objectStore(STORE_NAME)
        const countReq = store.count()
        countReq.onsuccess = () => {
          const excess = countReq.result - MAX_DB_ENTRIES
          if (excess <= 0) return
          const index = store.index("t")
          let deleted = 0
          const cursorReq = index.openCursor()
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result
            if (!cursor || deleted >= excess) return
            cursor.delete()
            deleted++
            cursor.continue()
          }
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  }

  async clear(): Promise<void> {
    this.memory.clear()
    const db = await this.openDb()
    if (!db) return
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite")
        tx.objectStore(STORE_NAME).clear()
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  }
}
