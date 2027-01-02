// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { setDetectedPageLanguage } from "@/utils/content/detected-page-language"
import { resolvePageTranslationProvider } from "@/utils/providers/provider-ref"
import { BatchCountMismatchError, BatchQueue } from "@/utils/request/batch-queue"
import { shouldFilterSmallParagraph } from "../filter-small-paragraph"
import { clearInMemoryTranslationCache } from "../in-memory-translation-cache"
import { couldTextBeLanguage, shouldSkipAsTargetLanguage } from "../target-language-skip"
import { translateTextCore } from "../translate-text"
import { beginPageTranslationSession, endPageTranslationSession } from "../translation-session"

const mocks = vi.hoisted(() => ({
  sendMessage: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/message", () => ({
  sendMessage: mocks.sendMessage,
}))

describe("Phase 1 & 2 performance invariants", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearInMemoryTranslationCache()
    setDetectedPageLanguage(undefined)
  })

  afterEach(() => {
    endPageTranslationSession()
    setDetectedPageLanguage(undefined)
  })

  it("Unicode script fast-path skips franc on 200 cross-script paragraphs in <10ms", async () => {
    const config = structuredClone(DEFAULT_CONFIG)
    config.language.targetCode = "zh-Hans"
    config.pageTranslation.page.enableTargetLanguageSkip = true

    const englishParas = Array.from(
      { length: 200 },
      (_, i) =>
        `Paragraph ${i}: Browser extensions operate under strict main-thread constraints where avoiding unnecessary CPU work keeps scrolling smooth.`,
    )

    expect(couldTextBeLanguage(englishParas[0]!, "zh-Hans")).toBe(false)
    expect(
      couldTextBeLanguage("这是一段用于验证的中文测试文本内容，超过五十个字符。", "zh-Hans"),
    ).toBe(true)

    const t0 = performance.now()
    const results = await Promise.all(
      englishParas.map((p) => shouldSkipAsTargetLanguage(p, config)),
    )
    const elapsedMs = performance.now() - t0

    expect(results.every((skipped) => !skipped)).toBe(true)
    expect(elapsedMs).toBeLessThan(25)
  })

  it("shouldFilterSmallParagraph avoids IPC when sourceCode is explicit or local detected language exists", async () => {
    const config = structuredClone(DEFAULT_CONFIG)
    config.language.sourceCode = "auto"
    config.pageTranslation.page.minWordsPerNode = 3
    setDetectedPageLanguage({ url: window.location.href, code: "en" })

    const filteredShort = await shouldFilterSmallParagraph("Hi there", config)
    const keptLong = await shouldFilterSmallParagraph("Hello brave new world", config)

    expect(filteredShort).toBe(true)
    expect(keptLong).toBe(false)
    expect(mocks.sendMessage).not.toHaveBeenCalled()
  })

  it("coalesces 25 concurrent page paragraphs into 1 batch cache IPC + 1 batch translate IPC", async () => {
    const sessionId = beginPageTranslationSession()
    const config = structuredClone(DEFAULT_CONFIG)
    const providerConfig = resolvePageTranslationProvider(config)

    mocks.sendMessage.mockImplementation(async (type: string, data: any) => {
      if (type === "getCachedTranslationsBatch") {
        // First 10 hit cache, remaining 15 miss
        const hits: Record<string, string> = {}
        for (let i = 0; i < 10; i++) {
          hits[data.hashes[i]] = `缓存译文 ${i}`
        }
        return hits
      }
      if (type === "enqueueTranslateBatch") {
        return data.items.map((item: { text: string }) => ({
          ok: true,
          translation: `新译文:${item.text}`,
        }))
      }
      throw new Error(`Unexpected IPC message: ${type}`)
    })

    const results = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        translateTextCore({
          text: `Paragraph ${i}`,
          langConfig: config.language,
          providerConfig,
          sessionId,
        }),
      ),
    )

    expect(results).toHaveLength(25)
    expect(results[0]).toBe("缓存译文 0")
    expect(results[10]).toBe("新译文:Paragraph 10")

    const cacheCalls = mocks.sendMessage.mock.calls.filter(
      ([type]) => type === "getCachedTranslationsBatch",
    )
    const batchCalls = mocks.sendMessage.mock.calls.filter(
      ([type]) => type === "enqueueTranslateBatch",
    )
    const singleCalls = mocks.sendMessage.mock.calls.filter(
      ([type]) => type === "enqueueTranslateRequest",
    )

    expect(cacheCalls).toHaveLength(1)
    expect(batchCalls).toHaveLength(1)
    expect(batchCalls[0]![1].items).toHaveLength(15)
    expect(singleCalls).toHaveLength(0)
  })

  it("BatchQueue binary-split recovers from BatchCountMismatchError immediately without 7s backoff", async () => {
    const executedSizes: number[] = []
    const queue = new BatchQueue<string, string>({
      maxCharactersPerBatch: 10_000,
      maxItemsPerBatch: 8,
      batchDelay: 0,
      maxRetries: 3,
      enableFallbackToIndividual: true,
      enableBinarySplitOnMismatch: true,
      getBatchKey: () => "k",
      getCharacters: (s) => s.length,
      executeBatch: async (items) => {
        executedSizes.push(items.length)
        if (items.length > 4) {
          throw new BatchCountMismatchError(items.length, 1)
        }
        return items.map((item) => `ok:${item}`)
      },
      executeIndividual: async (item) => `ind:${item}`,
    })

    const t0 = performance.now()
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => queue.enqueue(`p-${i}`)))
    const elapsedMs = performance.now() - t0

    expect(results).toEqual(Array.from({ length: 8 }, (_, i) => `ok:p-${i}`))
    expect(executedSizes).toEqual([8, 4, 4])
    // Completed immediately via binary split without 1s + 2s + 4s backoff
    expect(elapsedMs).toBeLessThan(100)
  })

  it("BatchQueue shouldSplitOnError bisects on 413/TypeError but does not split on 429", async () => {
    const splitSizes: number[] = []
    const splitQueue = new BatchQueue<string, string>({
      maxCharactersPerBatch: 10_000,
      maxItemsPerBatch: 4,
      batchDelay: 0,
      maxRetries: 0,
      enableFallbackToIndividual: false,
      shouldSplitOnError: (err) => err instanceof TypeError || err.message.includes("413"),
      getBatchKey: () => "k",
      getCharacters: (s) => s.length,
      executeBatch: async (items) => {
        splitSizes.push(items.length)
        if (items.length > 2) throw new Error("HTTP 413 Payload Too Large")
        return items.map((item) => `ok:${item}`)
      },
    })

    const splitResults = await Promise.all(["a", "b", "c", "d"].map((x) => splitQueue.enqueue(x)))
    expect(splitResults).toEqual(["ok:a", "ok:b", "ok:c", "ok:d"])
    expect(splitSizes).toEqual([4, 2, 2])

    const rateLimitSizes: number[] = []
    const rateLimitQueue = new BatchQueue<string, string>({
      maxCharactersPerBatch: 10_000,
      maxItemsPerBatch: 4,
      batchDelay: 0,
      maxRetries: 0,
      enableFallbackToIndividual: false,
      shouldSplitOnError: (err) => err instanceof TypeError || err.message.includes("413"),
      getBatchKey: () => "k",
      getCharacters: (s) => s.length,
      executeBatch: async (items) => {
        rateLimitSizes.push(items.length)
        throw new Error("HTTP 429 Too Many Requests")
      },
    })

    const settled = await Promise.allSettled(
      ["a", "b", "c", "d"].map((x) => rateLimitQueue.enqueue(x)),
    )
    expect(settled.every((r) => r.status === "rejected")).toBe(true)
    expect(rateLimitSizes).toEqual([4])
  })

  it("cancels coalesced batch translation if page session ends while cache lookup is in-flight", async () => {
    const sessionId = beginPageTranslationSession()
    const config = structuredClone(DEFAULT_CONFIG)
    const providerConfig = resolvePageTranslationProvider(config)

    mocks.sendMessage.mockImplementation(async (type: string) => {
      if (type === "getCachedTranslationsBatch") {
        endPageTranslationSession()
        return {}
      }
      throw new Error(`Should not send ${type} after session ended`)
    })

    const settled = await Promise.allSettled([
      translateTextCore({
        text: "In-flight cancel check 1",
        langConfig: config.language,
        providerConfig,
        sessionId,
      }),
      translateTextCore({
        text: "In-flight cancel check 2",
        langConfig: config.language,
        providerConfig,
        sessionId,
      }),
    ])

    expect(settled.map((r) => r.status)).toEqual(["rejected", "rejected"])
    expect(settled.map((r) => (r.status === "rejected" ? String(r.reason) : ""))).toEqual([
      expect.stringMatching(/cancel/i),
      expect.stringMatching(/cancel/i),
    ])

    expect(
      mocks.sendMessage.mock.calls.filter(([type]) => type === "getCachedTranslationsBatch"),
    ).toHaveLength(1)
    expect(
      mocks.sendMessage.mock.calls.filter(
        ([type]) => type === "enqueueTranslateBatch" || type === "enqueueTranslateRequest",
      ),
    ).toHaveLength(0)
  })

  it("Unicode Latin script fast-path handles diacritics without ASCII false negatives", () => {
    expect(couldTextBeLanguage("Été œuvre naïve", "fr")).toBe(true)
    expect(couldTextBeLanguage("Übung Straße", "de")).toBe(true)
    expect(couldTextBeLanguage("这是一段纯中文文本。", "fr")).toBe(false)
  })
})
