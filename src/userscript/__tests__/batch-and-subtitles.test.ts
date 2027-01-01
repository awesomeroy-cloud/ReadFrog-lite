// @vitest-environment jsdom
import type { StreamLike } from "../platform/http"
import { describe, expect, it, vi } from "vitest"
import { isAlreadyTargetLanguage, isTranslatableText } from "../lang-detect"
import { renderSafeMarkdown } from "../markdown"
import { DEFAULT_USERSCRIPT_CONFIG } from "../platform/storage"
import {
  findActiveCue,
  formatSrt,
  parseBilibiliSubtitle,
  parseYouTubeTimedText,
} from "../subtitles"
import { UserscriptTranslator } from "../translator"

describe("lang-detect", () => {
  it("filters noise and detects already-target-language text", () => {
    expect(isTranslatableText("12345")).toBe(false)
    expect(isTranslatableText("https://example.com/a")).toBe(false)
    expect(isTranslatableText("Hello world")).toBe(true)

    expect(isAlreadyTargetLanguage("这是一段中文测试文本", "zh-CN")).toBe(true)
    expect(isAlreadyTargetLanguage("Hello world from Read Frog", "zh-CN")).toBe(false)
    expect(isAlreadyTargetLanguage("This is an English paragraph.", "en")).toBe(true)
    expect(isAlreadyTargetLanguage("これは日本語のテストです", "ja")).toBe(true)
  })
})

describe("renderSafeMarkdown", () => {
  it("escapes XSS payloads and renders markdown formatting", () => {
    const html = renderSafeMarkdown(
      "# 标题\n\n<script>alert(1)</script> **加粗** `code`\n- 条目\n```js\nconst a = 1\n```",
    )
    expect(html).not.toContain("<script>")
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(html).toContain("<h1>标题</h1>")
    expect(html).toContain("<strong>加粗</strong>")
    expect(html).toContain("<code>code</code>")
    expect(html).toContain("<ul><li>条目</li></ul>")
    expect(html).toContain("<pre><code>const a = 1</code></pre>")
  })
})

describe("UserscriptTranslator batching & streaming", () => {
  it("coalesces concurrent Google translate calls into a single batched request", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json([[["⟦0⟧\n你好\n\n⟦1⟧\n世界\n\n⟦2⟧\n测试", "src"]]]),
    )
    const translator = new UserscriptTranslator(fetcher, undefined, { batchDelayMs: 5 })

    const results = await Promise.all([
      translator.translate("Hello", DEFAULT_USERSCRIPT_CONFIG),
      translator.translate("World", DEFAULT_USERSCRIPT_CONFIG),
      translator.translate("Hello", DEFAULT_USERSCRIPT_CONFIG),
      translator.translate("Test", DEFAULT_USERSCRIPT_CONFIG),
    ])

    expect(results).toEqual(["你好", "世界", "你好", "测试"])
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it("falls back to per-item Google calls if markers are broken", async () => {
    let call = 0
    const fetcher = vi.fn<typeof fetch>(async () => {
      call++
      if (call === 1) return Response.json([[["broken output without markers", "src"]]])
      return Response.json([[["译文", "src"]]])
    })
    const translator = new UserscriptTranslator(fetcher, undefined, { batchDelayMs: 0 })

    const results = await translator.translateBatch(["One", "Two"], DEFAULT_USERSCRIPT_CONFIG)
    expect(results).toEqual(["译文", "译文"])
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it("supports DeepL native batch translation", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ translations: [{ text: "你好" }, { text: "世界" }] }),
    )
    const translator = new UserscriptTranslator(fetcher, undefined, { batchDelayMs: 0 })
    const results = await translator.translateBatch(["Hello", "World"], {
      ...DEFAULT_USERSCRIPT_CONFIG,
      translator: {
        provider: "deepl",
        baseURL: "https://api-free.deepl.com/v2",
        apiKey: "dl-key",
        model: "",
        customPrompt: "",
      },
    })
    expect(results).toEqual(["你好", "世界"])
    expect(fetcher).toHaveBeenCalledOnce()
    const reqBody = fetcher.mock.calls[0]?.[1]?.body
    expect(JSON.parse(typeof reqBody === "string" ? reqBody : "{}")).toEqual({
      text: ["Hello", "World"],
      target_lang: "ZH-HANS",
    })
  })

  it("supports OpenAI, Gemini, and Claude SSE streaming chat", async () => {
    const openAiStreamer = vi.fn<StreamLike>(async (_url, _init, onChunk) => {
      onChunk('data: {"choices":[{"delta":{"content":"你"}}]}\n')
      onChunk('data: {"choices":[{"delta":{"content":"好"}}]}\n')
      onChunk("data: [DONE]\n")
    })
    const t1 = new UserscriptTranslator(vi.fn<typeof fetch>(), undefined, {
      streamer: openAiStreamer,
    })
    const d1: string[] = []
    const full1 = await t1.streamChat(
      [{ role: "user", content: "hi" }],
      {
        ...DEFAULT_USERSCRIPT_CONFIG,
        translator: {
          provider: "openai",
          baseURL: "https://api.openai.com/v1",
          apiKey: "k",
          model: "gpt-4o-mini",
          customPrompt: "",
        },
      },
      { onDelta: (d) => d1.push(d) },
    )
    expect(full1).toBe("你好")
    expect(d1).toEqual(["你", "好"])

    const geminiStreamer = vi.fn<StreamLike>(async (_url, _init, onChunk) => {
      onChunk('data: {"candidates":[{"content":{"parts":[{"text":"G"}]}}]}\n')
    })
    const t2 = new UserscriptTranslator(vi.fn<typeof fetch>(), undefined, {
      streamer: geminiStreamer,
    })
    expect(
      await t2.streamChat(
        [{ role: "user", content: "hi" }],
        {
          ...DEFAULT_USERSCRIPT_CONFIG,
          translator: {
            provider: "gemini",
            baseURL: "https://generativelanguage.googleapis.com/v1beta",
            apiKey: "k",
            model: "gemini-2.5-flash",
            customPrompt: "",
          },
        },
        { onDelta: () => {} },
      ),
    ).toBe("G")

    const claudeStreamer = vi.fn<StreamLike>(async (_url, _init, onChunk) => {
      onChunk('data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"C"}}\n')
    })
    const t3 = new UserscriptTranslator(vi.fn<typeof fetch>(), undefined, {
      streamer: claudeStreamer,
    })
    expect(
      await t3.streamChat(
        [{ role: "user", content: "hi" }],
        {
          ...DEFAULT_USERSCRIPT_CONFIG,
          translator: {
            provider: "claude",
            baseURL: "https://api.anthropic.com/v1",
            apiKey: "k",
            model: "claude-sonnet-4-20250514",
            customPrompt: "",
          },
        },
        { onDelta: () => {} },
      ),
    ).toBe("C")
  })
})

describe("subtitle parsers & SRT export", () => {
  it("parses YouTube json3 and XML captions", () => {
    const json3 = JSON.stringify({
      events: [
        { tStartMs: 1000, dDurationMs: 2500, segs: [{ utf8: "Hello " }, { utf8: "world" }] },
      ],
    })
    expect(parseYouTubeTimedText(json3)).toEqual([{ start: 1, end: 3.5, text: "Hello world" }])

    const xml = `<transcript><text start="2.0" dur="1.5">Hi &amp; bye</text></transcript>`
    expect(parseYouTubeTimedText(xml)).toEqual([{ start: 2, end: 3.5, text: "Hi & bye" }])
  })

  it("parses Bilibili subtitles, finds active cue, and exports bilingual SRT", () => {
    const bili = JSON.stringify({
      body: [
        { from: 0, to: 2, content: "First line" },
        { from: 2.5, to: 5, content: "Second line" },
      ],
    })
    const cues = parseBilibiliSubtitle(bili)
    expect(cues).toHaveLength(2)
    expect(findActiveCue(cues, 1.2)).toBe(0)
    expect(findActiveCue(cues, 2.2)).toBe(-1)
    expect(findActiveCue(cues, 3.0)).toBe(1)

    const srt = formatSrt(cues, new Map([[0, "第一行"]]))
    expect(srt).toContain("00:00:00,000 --> 00:00:02,000\nFirst line\n第一行")
    expect(srt).toContain("00:00:02,500 --> 00:00:05,000\nSecond line")
  })
})
