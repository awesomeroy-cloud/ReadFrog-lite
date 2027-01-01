import type { UserscriptConfig } from "./platform/storage"
import type { FetchLike } from "@/utils/server/custom-tts/synthesize"
import { gmFetch } from "./platform/http"

const MAX_CACHE_SIZE = 500
const MAX_CONCURRENCY = 4

export class UserscriptTranslator {
  private cache = new Map<string, string>()
  private activeCount = 0
  private queue: Array<() => void> = []

  constructor(private readonly fetcher: FetchLike = gmFetch) {}

  clearCache() {
    this.cache.clear()
  }

  async translate(text: string, config: UserscriptConfig): Promise<string> {
    const trimmed = text.trim()
    if (!trimmed) return ""

    const key = [
      config.translator.provider,
      config.translator.baseURL,
      config.translator.model,
      config.targetLang,
      trimmed,
    ].join("\0")

    const cached = this.cache.get(key)
    if (cached !== undefined) return cached

    const result = await this.runWithLimit(() =>
      config.translator.provider === "openai"
        ? this.translateWithOpenAI(trimmed, config)
        : this.translateWithGoogle(trimmed, config.targetLang),
    )

    if (result) {
      if (this.cache.size >= MAX_CACHE_SIZE) {
        const oldestKey = this.cache.keys().next().value
        if (oldestKey !== undefined) this.cache.delete(oldestKey)
      }
      this.cache.set(key, result)
    }

    return result
  }

  private runWithLimit<T>(task: () => Promise<T>): Promise<T> {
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

      if (this.activeCount < MAX_CONCURRENCY) {
        start()
      } else {
        this.queue.push(start)
      }
    })
  }

  private async translateWithGoogle(text: string, targetLang: string): Promise<string> {
    const params = new URLSearchParams({
      client: "gtx",
      sl: "auto",
      tl: targetLang,
      dt: "t",
      q: text,
    })
    const url = `https://translate.googleapis.com/translate_a/single?${params.toString()}`
    const response = await this.fetcher(url, { method: "GET" })
    if (!response.ok) {
      const body = (await response.text().catch(() => "")).trim().slice(0, 300)
      throw new Error(`HTTP ${response.status}: ${body || response.statusText}`)
    }
    const data = (await response.json()) as [Array<[string, ...unknown[]]>, ...unknown[]]
    const segments = data?.[0]
    if (!Array.isArray(segments)) {
      throw new Error("Unexpected Google Translate response format")
    }
    return segments.map((seg) => (Array.isArray(seg) ? (seg[0] ?? "") : "")).join("")
  }

  private async translateWithOpenAI(text: string, config: UserscriptConfig): Promise<string> {
    const baseURL = (config.translator.baseURL || "https://api.openai.com/v1")
      .trim()
      .replace(/\/+$/, "")
    const model = config.translator.model.trim() || "gpt-4o-mini"
    const apiKey = config.translator.apiKey.trim()
    const isLocal = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(baseURL)
    if (!apiKey && !isLocal) {
      throw new Error("OpenAI API Key is required for LLM translation.")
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
          {
            role: "system",
            content: `Translate the user's text into ${config.targetLang}. Output only the translation with no explanation.`,
          },
          { role: "user", content: text },
        ],
      }),
    })

    if (!response.ok) {
      const body = (await response.text().catch(() => "")).trim().slice(0, 300)
      throw new Error(`HTTP ${response.status}: ${body || response.statusText}`)
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    const content = data.choices?.[0]?.message?.content?.trim()
    if (!content) {
      throw new Error("LLM translation returned empty content")
    }
    return content
  }
}
