import type TranslationCache from "@/utils/db/dexie/tables/translation-cache"
import { db } from "@/utils/db/dexie/db"
import { createLogger } from "@/utils/logging/logger"

const log = createLogger("background/translation-cache-store")

const L1_CACHE_MAX_ENTRIES = 5_000
const WRITE_BUFFER_FLUSH_SIZE = 32
const WRITE_BUFFER_FLUSH_DELAY_MS = 50

interface CachedEntry {
  key: string
  translation: string
  createdAt: Date
}

// Background-wide L1 LRU cache (Map preserves insertion order for O(1) LRU eviction).
const l1Cache = new Map<string, CachedEntry>()
const pendingWrites = new Map<string, CachedEntry>()
let flushTimer: ReturnType<typeof setTimeout> | null = null

function l1Get(key: string): CachedEntry | undefined {
  const entry = l1Cache.get(key)
  if (!entry) return undefined
  l1Cache.delete(key)
  l1Cache.set(key, entry)
  return entry
}

function l1Set(entry: CachedEntry): void {
  if (l1Cache.has(entry.key)) {
    l1Cache.delete(entry.key)
  } else if (l1Cache.size >= L1_CACHE_MAX_ENTRIES) {
    const oldest = l1Cache.keys().next().value
    if (oldest !== undefined) l1Cache.delete(oldest)
  }
  l1Cache.set(entry.key, entry)
}

function supportsBulkPut(): boolean {
  return typeof (db.translationCache as { bulkPut?: unknown }).bulkPut === "function"
}

function supportsBulkGet(): boolean {
  return typeof (db.translationCache as { bulkGet?: unknown }).bulkGet === "function"
}

export async function flushTranslationCacheWrites(): Promise<void> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (pendingWrites.size === 0) return

  const batch = [...pendingWrites.values()]
  pendingWrites.clear()

  try {
    if (supportsBulkPut()) {
      await db.translationCache.bulkPut(batch)
    } else {
      await Promise.all(batch.map((entry) => db.translationCache.put(entry)))
    }
  } catch (error) {
    log.warn("Failed to flush batched translation cache writes", { count: batch.length, error })
  }
}

function scheduleWriteFlush(): void {
  if (pendingWrites.size >= WRITE_BUFFER_FLUSH_SIZE) {
    void flushTranslationCacheWrites()
    return
  }
  if (flushTimer !== null) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    void flushTranslationCacheWrites()
  }, WRITE_BUFFER_FLUSH_DELAY_MS)
}

export async function getCachedTranslationEntry(key: string): Promise<CachedEntry | undefined> {
  const useL1 = supportsBulkGet()
  if (useL1) {
    const memoryHit = l1Get(key)
    if (memoryHit) return memoryHit
  }

  const dbHit = await db.translationCache.get(key)
  if (!dbHit) return undefined

  const entry: CachedEntry = {
    key: dbHit.key ?? key,
    translation: dbHit.translation,
    createdAt: dbHit.createdAt ?? new Date(),
  }
  if (useL1) l1Set(entry)
  return entry
}

export async function getManyCachedTranslationEntries(
  keys: readonly string[],
): Promise<Map<string, CachedEntry>> {
  const useL1 = supportsBulkGet()
  const result = new Map<string, CachedEntry>()
  const missedKeys: string[] = []
  const missedSet = new Set<string>()

  for (const key of keys) {
    if (!key) continue
    const memoryHit = useL1 ? l1Get(key) : undefined
    if (memoryHit) {
      result.set(key, memoryHit)
    } else if (!missedSet.has(key)) {
      missedSet.add(key)
      missedKeys.push(key)
    }
  }

  if (missedKeys.length === 0) return result

  const dbRows: Array<TranslationCache | undefined> = useL1
    ? await db.translationCache.bulkGet(missedKeys)
    : await Promise.all(missedKeys.map((key) => db.translationCache.get(key)))

  for (let i = 0; i < missedKeys.length; i++) {
    const row = dbRows[i]
    if (!row) continue
    const key = missedKeys[i]!
    const entry: CachedEntry = {
      key: row.key ?? key,
      translation: row.translation,
      createdAt: row.createdAt ?? new Date(),
    }
    if (useL1) l1Set(entry)
    result.set(key, entry)
  }

  return result
}

export async function putCachedTranslationEntry(key: string, translation: string): Promise<void> {
  const entry: CachedEntry = { key, translation, createdAt: new Date() }

  // In production Dexie, populate L1 immediately and coalesce IDB writes into
  // a single bulkPut transaction. Under lightweight test mocks that only stub
  // `.put()`, write directly without L1 state leaking across tests.
  if (supportsBulkPut()) {
    l1Set(entry)
    pendingWrites.set(key, entry)
    scheduleWriteFlush()
    return
  }

  await db.translationCache.put(entry)
}

export async function deleteCachedTranslationEntry(key: string): Promise<void> {
  l1Cache.delete(key)
  pendingWrites.delete(key)
  await db.translationCache.delete(key)
}

export function clearTranslationCacheMemory(): void {
  l1Cache.clear()
  pendingWrites.clear()
  if (flushTimer !== null) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
}
