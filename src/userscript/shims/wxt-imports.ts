type WatchCallback<T> = (newValue: T | null, oldValue: T | null) => void

const memoryItems = new Map<string, unknown>()
const memoryMeta = new Map<string, Record<string, unknown>>()
const watchers = new Map<string, Set<WatchCallback<unknown>>>()

function readRaw(key: string): unknown {
  if (memoryItems.has(key)) return memoryItems.get(key) ?? null
  if (typeof GM_getValue === "function") {
    const val = GM_getValue<unknown>(`rf-store:${key}`, null)
    if (val !== null && val !== undefined) return val
  }
  return null
}

function notifyWatchers(key: string, next: unknown, prev: unknown) {
  const set = watchers.get(key)
  if (!set) return
  for (const cb of set) cb(next, prev)
}

export const browser = {
  runtime: {
    getManifest: () => ({
      version: typeof __USERSCRIPT_VERSION__ === "string" ? __USERSCRIPT_VERSION__ : "2.0.0",
    }),
    getURL: (p: string) => p,
  },
}

export const storage = {
  async getItem<T>(key: string): Promise<T | null> {
    return readRaw(key) as T | null
  },
  async setItem(key: string, value: unknown): Promise<void> {
    const prev = readRaw(key)
    memoryItems.set(key, value)
    if (typeof GM_setValue === "function") {
      GM_setValue(`rf-store:${key}`, value)
    }
    notifyWatchers(key, value, prev)
  },
  async removeItem(key: string): Promise<void> {
    const prev = readRaw(key)
    memoryItems.delete(key)
    memoryMeta.delete(key)
    if (typeof GM_setValue === "function") {
      GM_setValue(`rf-store:${key}`, null)
    }
    notifyWatchers(key, null, prev)
  },
  async getMeta<T extends Record<string, unknown>>(key: string): Promise<T | null> {
    return (memoryMeta.get(key) as T | undefined) ?? null
  },
  async setMeta(key: string, meta: Record<string, unknown>): Promise<void> {
    memoryMeta.set(key, meta)
  },
  watch<T>(key: string, callback: WatchCallback<T>): () => void {
    let set = watchers.get(key)
    if (!set) {
      set = new Set()
      watchers.set(key, set)
    }
    const wrapped = callback as WatchCallback<unknown>
    set.add(wrapped)
    return () => {
      set.delete(wrapped)
    }
  },
}
