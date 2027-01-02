import { beforeEach, describe, expect, it, vi } from "vitest"

const store = new Map<string, { key: string; translation: string; createdAt: Date }>()

const dbMocks = vi.hoisted(() => ({
  get: vi.fn<(...args: any[]) => any>(),
  bulkGet: vi.fn<(...args: any[]) => any>(),
  put: vi.fn<(...args: any[]) => any>(),
  bulkPut: vi.fn<(...args: any[]) => any>(),
  delete: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/db/dexie/db", () => ({
  db: {
    translationCache: dbMocks,
  },
}))

describe("translation-cache-store (L1 LRU + bulk IDB)", () => {
  beforeEach(async () => {
    store.clear()
    vi.clearAllMocks()
    dbMocks.get.mockImplementation(async (key: string) => store.get(key))
    dbMocks.bulkGet.mockImplementation(async (keys: string[]) => keys.map((k) => store.get(k)))
    dbMocks.put.mockImplementation(async (row: any) => {
      store.set(row.key, row)
    })
    dbMocks.bulkPut.mockImplementation(async (rows: any[]) => {
      for (const row of rows) store.set(row.key, row)
    })
    dbMocks.delete.mockImplementation(async (key: string) => {
      store.delete(key)
    })
    const mod = await import("../translation-cache-store")
    mod.clearTranslationCacheMemory()
  })

  it("coalesces 200 cache lookups into 1 bulkGet and serves repeats from L1 with 0 IDB calls", async () => {
    const mod = await import("../translation-cache-store")
    const keys: string[] = []
    for (let i = 0; i < 200; i++) {
      const key = `hash-${i}`
      keys.push(key)
      store.set(key, { key, translation: `译文 ${i}`, createdAt: new Date() })
    }

    const firstPass = await mod.getManyCachedTranslationEntries(keys)
    expect(firstPass.size).toBe(200)
    expect(dbMocks.bulkGet).toHaveBeenCalledTimes(1)
    expect(dbMocks.get).not.toHaveBeenCalled()

    const secondPass = await mod.getManyCachedTranslationEntries(keys)
    expect(secondPass.size).toBe(200)
    expect(secondPass.get("hash-42")?.translation).toBe("译文 42")
    // Zero additional IndexedDB calls on L1 hit
    expect(dbMocks.bulkGet).toHaveBeenCalledTimes(1)
  })

  it("buffers bursts of writes into bulkPut while remaining immediately readable via L1", async () => {
    const mod = await import("../translation-cache-store")
    for (let i = 0; i < 32; i++) {
      await mod.putCachedTranslationEntry(`w-${i}`, `写入 ${i}`)
    }

    // Immediate read-your-own-writes consistency via L1
    const hit = await mod.getCachedTranslationEntry("w-10")
    expect(hit?.translation).toBe("写入 10")
    expect(dbMocks.get).not.toHaveBeenCalled()

    // 32 writes triggered 1 single bulkPut instead of 32 individual put calls
    expect(dbMocks.bulkPut).toHaveBeenCalledTimes(1)
    expect(dbMocks.bulkPut.mock.calls[0]![0]).toHaveLength(32)
    expect(dbMocks.put).not.toHaveBeenCalled()
  })

  it("evicts entries from L1 and IDB on delete and clear", async () => {
    const mod = await import("../translation-cache-store")
    await mod.putCachedTranslationEntry("k1", "v1")
    await mod.flushTranslationCacheWrites()

    await mod.deleteCachedTranslationEntry("k1")
    expect(await mod.getCachedTranslationEntry("k1")).toBeUndefined()

    await mod.putCachedTranslationEntry("k2", "v2")
    mod.clearTranslationCacheMemory()
    expect(await mod.getCachedTranslationEntry("k2")).toBeUndefined()
  })
})
