import type { StreamLike } from "./platform/http"
import type { UserscriptConfig } from "./platform/storage"
import type { FetchLike } from "@/utils/server/custom-tts/synthesize"
import { UserscriptTranslationCache } from "./platform/cache"
import { gmFetch, gmStream } from "./platform/http"
import { TRANSLATOR_PROVIDER_DEFAULTS } from "./platform/storage"

export interface ChatMessage {
  role: "system" | "user" | "assistant"
  content: string
}

interface PendingBatchItem {
  text: string
  key: string
  config: UserscriptConfig
  resolve: (value: string) => void
  reject: (reason: unknown) => void
}

const MAX_BATCH_ITEMS = 16
const DEFAULT_BATCH_DELAY_MS = 20
const GOOGLE_MARKER_OPEN = "⟦"
const GOOGLE_MARKER_CLOSE = "⟧"
const LOCAL_HOST_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i

function isLocalUrl(url: string): boolean {
  return LOCAL_HOST_RE.test(url)
}

function normalizeBaseURL(url: string, fallback: string): string {
  const trimmed = url.trim().replace(/\/+$/, "")
  return trimmed || fallback
}

function toDeepLTargetLang(targetLang: string): string {
  const normalized = targetLang.trim().toUpperCase()
  if (normalized === "ZH-CN" || normalized === "ZH") return "ZH-HANS"
  if (normalized === "ZH-TW" || normalized === "ZH-HK") return "ZH-HANT"
  if (normalized === "EN") return "EN-US"
  return normalized
}

function makeCacheKey(text: string, config: UserscriptConfig): string {
  return [
    config.translator.provider,
    config.translator.baseURL,
    config.translator.model,
    config.translator.customPrompt,
    config.targetLang,
    text,
  ].join("\0")
}

function makeConfigGroupKey(config: UserscriptConfig): string {
  return [
    config.translator.provider,
    config.translator.baseURL,
    config.translator.model,
    config.translator.customPrompt,
    config.targetLang,
  ].join("\0")
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i)
  return (fenced ? fenced[1]! : trimmed).trim()
}

function parseIndexedJsonObject(raw: string, expectedLength: number): string[] | null {
  try {
    const cleaned = stripJsonFence(raw)
    const parsed: unknown = JSON.parse(cleaned)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
    const record = parsed as Record<string, unknown>
    const out: string[] = []
    for (let i = 0; i < expectedLength; i++) {
      const value = record[String(i)]
      if (typeof value !== "string") return null
      out.push(value.trim())
    }
    return out
  } catch {
    return null
  }
}

function chunkTexts(texts: string[], maxChars: number): string[][] {
  const chunks: string[][] = []
  let current: string[] = []
  let chars = 0
  for (const text of texts) {
    if (
      current.length > 0 &&
      (current.length >= MAX_BATCH_ITEMS || chars + text.length > maxChars)
    ) {
      chunks.push(current)
      current = []
      chars = 0
    }
    current.push(text)
    chars += text.length
  }
  if (current.length > 0) chunks.push(current)
  return chunks
}

function buildSystemPrompt(config: UserscriptConfig, isBatch: boolean): string {
  const custom = config.translator.customPrompt.trim()
  const base = custom
    ? `${custom}\nTarget language: ${config.targetLang}.`
    : `Translate faithfully into ${config.targetLang}. Preserve meaning, tone, numbers, and inline code.`
  if (isBatch) {
    return `${base} The user provides a JSON object mapping string indices ("0", "1", ...) to source texts. Reply ONLY with a valid JSON object using the exact same keys and translated string values. No markdown fences or commentary.`
  }
  return `${base} Output ONLY the translation with no explanation.`
}

async function formatHttpError(response: Response): Promise<Error> {
  const body = (await response.text().catch(() => "")).trim().slice(0, 400)
  return new Error(`HTTP ${response.status}: ${body || response.statusText}`)
}

export class UserscriptTranslator {
  private cache: UserscriptTranslationCache
  private inflight = new Map<string, Promise<string>>()
  private pendingBatch: PendingBatchItem[] = []
  private batchTimer: ReturnType<typeof setTimeout> | null = null
  private activeCount = 0
  private queue: Array<() => void> = []
  private batchDelayMs: number
  private streamer: StreamLike

  constructor(
    private readonly fetcher: FetchLike = gmFetch,
    cache?: UserscriptTranslationCache,
    options?: { batchDelayMs?: number; streamer?: StreamLike },
  ) {
    this.cache = cache ?? new UserscriptTranslationCache()
    this.batchDelayMs = options?.batchDelayMs ?? DEFAULT_BATCH_DELAY_MS
    this.streamer = options?.streamer ?? gmStream
  }

  getMemoryCacheCount(): number {
    return this.cache.getMemoryCount()
  }

  clearCache(): Promise<void> {
    return this.cache.clear()
  }

  async translate(text: string, config: UserscriptConfig): Promise<string> {
    const trimmed = text.trim()
    if (!trimmed) return ""

    const key = makeCacheKey(trimmed, config)
    const memHit = this.cache.getSync(key)
    if (memHit !== undefined) return memHit

    const inflightHit = this.inflight.get(key)
    if (inflightHit) return inflightHit

    const promise = (async () => {
      const dbHits = await this.cache.getMany([key])
      const hit = dbHits.get(key)
      if (hit !== undefined) return hit

      return new Promise<string>((resolve, reject) => {
        this.pendingBatch.push({ text: trimmed, key, config, resolve, reject })
        if (!this.batchTimer) {
          this.batchTimer = setTimeout(() => {
            this.batchTimer = null
            void this.flushPendingBatch()
          }, this.batchDelayMs)
        }
      })
    })().finally(() => {
      this.inflight.delete(key)
    })

    this.inflight.set(key, promise)
    return promise
  }

  async translateBatch(texts: string[], config: UserscriptConfig): Promise<string[]> {
    const trimmed = texts.map((t) => t.trim())
    const results = new Array<string>(trimmed.length).fill("")
    const uniqueMisses = new Map<string, { text: string; indices: number[] }>()
    const keys: string[] = []

    for (let i = 0; i < trimmed.length; i++) {
      const item = trimmed[i]!
      if (!item) continue
      const key = makeCacheKey(item, config)
      keys.push(key)
      const existing = uniqueMisses.get(key)
      if (existing) {
        existing.indices.push(i)
      } else {
        uniqueMisses.set(key, { text: item, indices: [i] })
      }
    }

    if (uniqueMisses.size === 0) return results

    const hits = await this.cache.getMany(keys)
    const missTexts: string[] = []
    const missKeys: string[] = []
    for (const [key, entry] of uniqueMisses) {
      const cached = hits.get(key)
      if (cached !== undefined) {
        for (const idx of entry.indices) results[idx] = cached
      } else {
        missKeys.push(key)
        missTexts.push(entry.text)
      }
    }

    if (missTexts.length === 0) return results

    const chunks = chunkTexts(missTexts, config.batchMaxChars)
    let offset = 0
    const cacheWrites: Array<[string, string]> = []
    const tasks: Array<Promise<void>> = []

    for (const chunk of chunks) {
      const chunkStart = offset
      offset += chunk.length
      tasks.push(
        this.runWithLimit(config.concurrency, () => this.requestBatch(chunk, config)).then(
          (translated) => {
            for (let j = 0; j < chunk.length; j++) {
              const key = missKeys[chunkStart + j]!
              const value = translated[j] ?? ""
              const indices = uniqueMisses.get(key)?.indices ?? []
              for (const idx of indices) results[idx] = value
              if (value) cacheWrites.push([key, value])
            }
          },
        ),
      )
    }

    await Promise.all(tasks)
    if (cacheWrites.length > 0) {
      await this.cache.setMany(cacheWrites)
    }
    return results
  }

  private async flushPendingBatch(): Promise<void> {
    const items = this.pendingBatch.splice(0)
    if (items.length === 0) return

    // Group by config signature so mixed providers never collide.
    const groups = new Map<string, PendingBatchItem[]>()
    for (const item of items) {
      const groupKey = makeConfigGroupKey(item.config)
      const group = groups.get(groupKey)
      if (group) {
        group.push(item)
      } else {
        groups.set(groupKey, [item])
      }
    }

    for (const group of groups.values()) {
      const config = group[0]!.config
      // Deduplicate identical texts within the same micro-batch.
      const uniqueItems = new Map<string, PendingBatchItem[]>()
      for (const item of group) {
        const list = uniqueItems.get(item.key)
        if (list) {
          list.push(item)
        } else {
          uniqueItems.set(item.key, [item])
        }
      }
      const uniqueEntries = [...uniqueItems.entries()]
      const chunks = chunkTexts(
        uniqueEntries.map(([, list]) => list[0]!.text),
        config.batchMaxChars,
      )

      let offset = 0
      for (const chunk of chunks) {
        const chunkEntries = uniqueEntries.slice(offset, offset + chunk.length)
        offset += chunk.length
        this.runWithLimit(config.concurrency, () => this.requestBatch(chunk, config)).then(
          async (translated) => {
            const writes: Array<[string, string]> = []
            for (let i = 0; i < chunkEntries.length; i++) {
              const [key, waiters] = chunkEntries[i]!
              const value = translated[i] ?? ""
              if (value) writes.push([key, value])
              for (const waiter of waiters) waiter.resolve(value)
            }
            if (writes.length > 0) {
              await this.cache.setMany(writes)
            }
          },
          (error: unknown) => {
            for (const [, waiters] of chunkEntries) {
              for (const waiter of waiters) waiter.reject(error)
            }
          },
        )
      }
    }
  }

  private runWithLimit<T>(limit: number, task: () => Promise<T>): Promise<T> {
    const effectiveLimit = Math.max(1, limit)
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        this.activeCount++
        task()
          .then(resolve, reject)
          .finally(() => {
            this.activeCount--
            const next = this.queue.shift()
            if (next) next()
          })
      }
      if (this.activeCount < effectiveLimit) {
        start()
      } else {
        this.queue.push(start)
      }
    })
  }

  private async requestBatch(texts: string[], config: UserscriptConfig): Promise<string[]> {
    if (texts.length === 0) return []
    const provider = config.translator.provider
    if (provider === "google") {
      return this.translateBatchGoogle(texts, config.targetLang)
    }
    if (provider === "deepl") {
      return this.translateBatchDeepL(texts, config)
    }
    return this.translateBatchLLM(texts, config)
  }

  private async translateSingleGoogle(text: string, targetLang: string): Promise<string> {
    const params = new URLSearchParams({
      client: "gtx",
      sl: "auto",
      tl: targetLang,
      dt: "t",
      q: text,
    })
    const url = `https://translate.googleapis.com/translate_a/single?${params.toString()}`
    const response = await this.fetcher(url, { method: "GET" })
    if (!response.ok) throw await formatHttpError(response)
    const data = (await response.json()) as [Array<[string, ...unknown[]]>, ...unknown[]]
    const segments = data?.[0]
    if (!Array.isArray(segments)) {
      throw new Error("Unexpected Google Translate response format")
    }
    return segments.map((seg) => (Array.isArray(seg) ? (seg[0] ?? "") : "")).join("")
  }

  private async translateBatchGoogle(texts: string[], targetLang: string): Promise<string[]> {
    if (texts.length === 1) {
      return [await this.translateSingleGoogle(texts[0]!, targetLang)]
    }

    const joined = texts
      .map((text, idx) => `${GOOGLE_MARKER_OPEN}${idx}${GOOGLE_MARKER_CLOSE}\n${text}`)
      .join("\n\n")
    const combined = await this.translateSingleGoogle(joined, targetLang)

    const out: string[] = []
    for (let i = 0; i < texts.length; i++) {
      const startRe = new RegExp(`${GOOGLE_MARKER_OPEN}\\s*${i}\\s*${GOOGLE_MARKER_CLOSE}`)
      const startMatch = startRe.exec(combined)
      if (!startMatch) {
        return Promise.all(texts.map((text) => this.translateSingleGoogle(text, targetLang)))
      }
      const contentStart = startMatch.index + startMatch[0].length
      if (i === texts.length - 1) {
        out.push(combined.slice(contentStart).trim())
      } else {
        const nextRe = new RegExp(`${GOOGLE_MARKER_OPEN}\\s*${i + 1}\\s*${GOOGLE_MARKER_CLOSE}`)
        const nextMatch = nextRe.exec(combined.slice(contentStart))
        if (!nextMatch) {
          return Promise.all(texts.map((text) => this.translateSingleGoogle(text, targetLang)))
        }
        out.push(combined.slice(contentStart, contentStart + nextMatch.index).trim())
      }
    }
    return out
  }

  private async translateBatchDeepL(texts: string[], config: UserscriptConfig): Promise<string[]> {
    const baseURL = normalizeBaseURL(
      config.translator.baseURL,
      TRANSLATOR_PROVIDER_DEFAULTS.deepl.baseURL,
    )
    const apiKey = config.translator.apiKey.trim()
    if (!apiKey && !isLocalUrl(baseURL)) {
      throw new Error("DeepL API Key is required.")
    }

    const response = await this.fetcher(`${baseURL}/translate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `DeepL-Auth-Key ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        text: texts,
        target_lang: toDeepLTargetLang(config.targetLang),
      }),
    })
    if (!response.ok) throw await formatHttpError(response)
    const data = (await response.json()) as {
      translations?: Array<{ text?: string }>
    }
    const items = data.translations ?? []
    if (items.length !== texts.length) {
      throw new Error(`DeepL returned ${items.length} translations for ${texts.length} inputs`)
    }
    return items.map((item) => item.text?.trim() ?? "")
  }

  private async callLLMOnce(
    systemPrompt: string,
    userPrompt: string,
    config: UserscriptConfig,
  ): Promise<string> {
    const provider = config.translator.provider
    const defaults = TRANSLATOR_PROVIDER_DEFAULTS[provider]
    const baseURL = normalizeBaseURL(config.translator.baseURL, defaults.baseURL)
    const model = config.translator.model.trim() || defaults.model
    const apiKey = config.translator.apiKey.trim()
    if (!apiKey && !isLocalUrl(baseURL)) {
      throw new Error(`${provider} API Key is required for LLM requests.`)
    }

    if (provider === "gemini") {
      const response = await this.fetcher(
        `${baseURL}/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(apiKey ? { "x-goog-api-key": apiKey } : {}),
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: userPrompt }] }],
            generationConfig: { temperature: 0 },
          }),
        },
      )
      if (!response.ok) throw await formatHttpError(response)
      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
      }
      const content = data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim()
      if (!content) throw new Error("Gemini returned empty translation content")
      return content
    }

    if (provider === "claude") {
      const response = await this.fetcher(`${baseURL}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "anthropic-version": "2023-06-01",
          ...(apiKey ? { "x-api-key": apiKey } : {}),
        },
        body: JSON.stringify({
          model,
          max_tokens: 4096,
          temperature: 0,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        }),
      })
      if (!response.ok) throw await formatHttpError(response)
      const data = (await response.json()) as {
        content?: Array<{ type?: string; text?: string }>
      }
      const content = data.content
        ?.filter((part) => part.type === "text" || part.text)
        .map((part) => part.text ?? "")
        .join("")
        .trim()
      if (!content) throw new Error("Claude returned empty translation content")
      return content
    }

    const response = await this.fetcher(`${baseURL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    })
    if (!response.ok) throw await formatHttpError(response)
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    const content = data.choices?.[0]?.message?.content?.trim()
    if (!content) throw new Error("LLM translation returned empty content")
    return content
  }

  private async translateBatchLLM(texts: string[], config: UserscriptConfig): Promise<string[]> {
    if (texts.length === 1) {
      return [await this.callLLMOnce(buildSystemPrompt(config, false), texts[0]!, config)]
    }

    const payload: Record<string, string> = {}
    for (let i = 0; i < texts.length; i++) {
      payload[String(i)] = texts[i]!
    }
    const raw = await this.callLLMOnce(
      buildSystemPrompt(config, true),
      JSON.stringify(payload),
      config,
    )
    const parsed = parseIndexedJsonObject(raw, texts.length)
    if (parsed) return parsed

    // Fallback cleanly if the model ignored JSON formatting.
    return Promise.all(
      texts.map((text) => this.callLLMOnce(buildSystemPrompt(config, false), text, config)),
    )
  }

  async streamChat(
    messages: ChatMessage[],
    config: UserscriptConfig,
    callbacks: { onDelta: (delta: string) => void; signal?: AbortSignal },
  ): Promise<string> {
    const provider = config.translator.provider
    if (provider === "google" || provider === "deepl") {
      throw new Error("AI 对话与自定义指令需要选择 OpenAI 兼容、Gemini 或 Claude 协议。")
    }

    const defaults = TRANSLATOR_PROVIDER_DEFAULTS[provider]
    const baseURL = normalizeBaseURL(config.translator.baseURL, defaults.baseURL)
    const model = config.translator.model.trim() || defaults.model
    const apiKey = config.translator.apiKey.trim()
    if (!apiKey && !isLocalUrl(baseURL)) {
      throw new Error(`${provider} API Key is required for AI chat.`)
    }

    let fullText = ""
    let buffer = ""

    const emit = (delta: string) => {
      if (!delta) return
      fullText += delta
      callbacks.onDelta(delta)
    }

    const consumeSse = (chunk: string, onJson: (data: string) => void) => {
      buffer += chunk
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ""
      for (const line of lines) {
        if (!line.startsWith("data:")) continue
        const data = line.slice(5).trim()
        if (!data || data === "[DONE]") continue
        onJson(data)
      }
    }

    if (provider === "gemini") {
      const systemTexts = messages
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n\n")
      const contents = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        }))
      const url = `${baseURL}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`
      await this.streamer(
        url,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(apiKey ? { "x-goog-api-key": apiKey } : {}),
          },
          body: JSON.stringify({
            ...(systemTexts ? { systemInstruction: { parts: [{ text: systemTexts }] } } : {}),
            contents,
          }),
          signal: callbacks.signal,
        },
        (chunk) => {
          consumeSse(chunk, (jsonStr) => {
            try {
              const payload = JSON.parse(jsonStr) as {
                candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
              }
              const delta =
                payload.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? ""
              emit(delta)
            } catch {
              // Ignore incomplete SSE frames.
            }
          })
        },
      )
      return fullText
    }

    if (provider === "claude") {
      const systemTexts = messages
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n\n")
      const chatMessages = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role, content: m.content }))
      await this.streamer(
        `${baseURL}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "anthropic-version": "2023-06-01",
            ...(apiKey ? { "x-api-key": apiKey } : {}),
          },
          body: JSON.stringify({
            model,
            max_tokens: 4096,
            stream: true,
            ...(systemTexts ? { system: systemTexts } : {}),
            messages: chatMessages,
          }),
          signal: callbacks.signal,
        },
        (chunk) => {
          consumeSse(chunk, (jsonStr) => {
            try {
              const payload = JSON.parse(jsonStr) as {
                type?: string
                delta?: { type?: string; text?: string }
              }
              if (payload.type === "content_block_delta" && payload.delta?.text) {
                emit(payload.delta.text)
              }
            } catch {
              // Ignore incomplete SSE frames.
            }
          })
        },
      )
      return fullText
    }

    await this.streamer(
      `${baseURL}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model,
          stream: true,
          messages,
        }),
        signal: callbacks.signal,
      },
      (chunk) => {
        consumeSse(chunk, (jsonStr) => {
          try {
            const payload = JSON.parse(jsonStr) as {
              choices?: Array<{ delta?: { content?: string } }>
            }
            const delta = payload.choices?.[0]?.delta?.content ?? ""
            emit(delta)
          } catch {
            // Ignore incomplete SSE frames.
          }
        })
      },
    )
    return fullText
  }
}
