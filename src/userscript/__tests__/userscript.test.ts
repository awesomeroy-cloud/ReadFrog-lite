// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { detectScriptLanguage, isTranslatableText } from "../lang-detect"
import { gmFetch } from "../platform/http"
import {
  DEFAULT_USERSCRIPT_CONFIG,
  exportUserscriptConfigJson,
  importUserscriptConfigJson,
  loadUserscriptConfig,
  matchesSiteRule,
  saveUserscriptConfig,
  toExtensionConfig,
  USERSCRIPT_CONFIG_KEY,
} from "../platform/storage"
import { UserscriptTranslator } from "../translator"
import { UserscriptTTS } from "../tts"

afterEach(() => {
  localStorage.clear()
  document.body.innerHTML = ""
  vi.unstubAllGlobals()
})

describe("userscript storage & extension config adapter", () => {
  it("returns defaults, migrates legacy zh-CN, and clamps tuning fields", () => {
    expect(loadUserscriptConfig()).toEqual(DEFAULT_USERSCRIPT_CONFIG)
    saveUserscriptConfig({
      ...DEFAULT_USERSCRIPT_CONFIG,
      targetLang: "zh-CN" as typeof DEFAULT_USERSCRIPT_CONFIG.targetLang,
      concurrency: 99,
      batchMaxChars: 100,
      tts: {
        provider: "grok",
        baseURL: "https://grok.example/v1///",
        apiKey: "secret",
        model: "grok-voice-latest",
        voice: "eve",
        rate: 25,
      },
    })
    const loaded = loadUserscriptConfig()
    expect(loaded.targetLang).toBe("zh-Hans")
    expect(loaded.concurrency).toBe(16)
    expect(loaded.batchMaxChars).toBe(300)
    expect(loaded.tts.baseURL).toBe("https://grok.example/v1")
    expect(loaded.tts.rate).toBe(25)
    expect(localStorage.getItem(USERSCRIPT_CONFIG_KEY)).toBeTruthy()
  })

  it("maps UserscriptConfig to valid Read Frog extension Config", () => {
    const ext = toExtensionConfig({
      ...DEFAULT_USERSCRIPT_CONFIG,
      displayMode: "translationOnly",
      translationStyle: "blockquote",
      translator: {
        provider: "openai",
        baseURL: "https://llm.example/v1",
        apiKey: "k",
        model: "gpt-4o-mini",
        customPrompt: "",
      },
    })
    expect(ext.language.targetCode).toBe("zh-Hans")
    expect(ext.pageTranslation.mode).toBe("translationOnly")
    expect(ext.pageTranslation.translationNodeStyle.preset).toBe("blockquote")
    expect(ext.providersConfig.some((p) => p.id === ext.pageTranslation.providerId)).toBe(true)
  })

  it("matches site rules and supports JSON export/import", () => {
    expect(matchesSiteRule("news.ycombinator.com", ["ycombinator.com"])).toBe(true)
    expect(matchesSiteRule("a.medium.com", ["*.medium.com"])).toBe(true)
    expect(matchesSiteRule("example.org", ["*.medium.com"])).toBe(false)

    const exported = exportUserscriptConfigJson({
      ...DEFAULT_USERSCRIPT_CONFIG,
      targetLang: "ja",
      autoTranslateSites: ["News.YCombinator.com"],
    })
    const imported = importUserscriptConfigJson(exported)
    expect(imported.targetLang).toBe("ja")
    expect(imported.autoTranslateSites).toEqual(["news.ycombinator.com"])
    expect(() => importUserscriptConfigJson("[]")).toThrow("配置 JSON 格式无效")
  })
})

describe("lang-detect", () => {
  it("filters noise and detects Unicode script languages", () => {
    expect(isTranslatableText("12345")).toBe(false)
    expect(isTranslatableText("https://example.com")).toBe(false)
    expect(isTranslatableText("Hello world")).toBe(true)

    expect(detectScriptLanguage("这是一段中文测试文本")).toBe("zh-Hans")
    expect(detectScriptLanguage("これは日本語のテストです")).toBe("ja")
    expect(detectScriptLanguage("안녕하세요 테스트입니다")).toBe("ko")
    expect(detectScriptLanguage("This is an English paragraph.")).toBe("en")
  })
})

describe("gmFetch adapter", () => {
  it("uses GM_xmlhttpRequest and returns binary Response", async () => {
    const bytes = new Uint8Array([0xff, 0xf3, 0xc4, 0x00]).buffer
    const gmMock = vi.fn<(details: { onload?: (res: unknown) => void }) => { abort: () => void }>(
      (details) => {
        details.onload?.({
          status: 200,
          statusText: "OK",
          responseHeaders: "content-type: audio/mpeg\r\n",
          response: bytes,
          responseText: "",
        })
        return { abort: vi.fn<() => void>() }
      },
    )
    vi.stubGlobal("GM_xmlhttpRequest", gmMock)

    const response = await gmFetch("https://example.com/audio.mp3", { method: "GET" })
    expect(gmMock).toHaveBeenCalledOnce()
    expect(response.headers.get("content-type")).toBe("audio/mpeg")
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(bytes))
  })
})

describe("UserscriptTranslator", () => {
  it("coalesces concurrent Google calls into one batch and caches by hash", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json([[["⟦0⟧\n你好\n\n⟦1⟧\n世界", "src"]]]),
    )
    const translator = new UserscriptTranslator(fetcher, undefined, { batchDelayMs: 5 })

    const [a, b, c] = await Promise.all([
      translator.translate("Hello", DEFAULT_USERSCRIPT_CONFIG, { hash: "h-hello" }),
      translator.translate("World", DEFAULT_USERSCRIPT_CONFIG, { hash: "h-world" }),
      translator.translate("Hello", DEFAULT_USERSCRIPT_CONFIG, { hash: "h-hello" }),
    ])
    expect([a, b, c]).toEqual(["你好", "世界", "你好"])
    expect(fetcher).toHaveBeenCalledOnce()

    const cached = await translator.translate("Hello", DEFAULT_USERSCRIPT_CONFIG, {
      hash: "h-hello",
    })
    expect(cached).toBe("你好")
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it("falls back to per-item Google calls if markers are lost", async () => {
    let call = 0
    const fetcher = vi.fn<typeof fetch>(async () => {
      call++
      if (call === 1) return Response.json([[["output without markers", "src"]]])
      return Response.json([[["译文", "src"]]])
    })
    const translator = new UserscriptTranslator(fetcher, undefined, { batchDelayMs: 5 })
    const results = await Promise.all([
      translator.translate("One", DEFAULT_USERSCRIPT_CONFIG),
      translator.translate("Two", DEFAULT_USERSCRIPT_CONFIG),
    ])
    expect(results).toEqual(["译文", "译文"])
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it("keeps HTML format requests individual for Google and supports DeepL native batch", async () => {
    const googleFetcher = vi.fn<typeof fetch>(async () => Response.json([[["<b>你好</b>", "src"]]]))
    const t1 = new UserscriptTranslator(googleFetcher, undefined, { batchDelayMs: 5 })
    const htmlResults = await Promise.all([
      t1.translate("<b>Hi</b>", DEFAULT_USERSCRIPT_CONFIG, { textFormat: "html" }),
      t1.translate("<b>Bye</b>", DEFAULT_USERSCRIPT_CONFIG, { textFormat: "html" }),
    ])
    expect(htmlResults).toEqual(["<b>你好</b>", "<b>你好</b>"])
    expect(googleFetcher).toHaveBeenCalledTimes(2)

    const deeplFetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ translations: [{ text: "你好" }, { text: "世界" }] }),
    )
    const t2 = new UserscriptTranslator(deeplFetcher, undefined, { batchDelayMs: 5 })
    const dlResults = await Promise.all([
      t2.translate("Hello", {
        ...DEFAULT_USERSCRIPT_CONFIG,
        translator: {
          provider: "deepl",
          baseURL: "https://api-free.deepl.com/v2",
          apiKey: "dl-key",
          model: "",
          customPrompt: "",
        },
      }),
      t2.translate("World", {
        ...DEFAULT_USERSCRIPT_CONFIG,
        translator: {
          provider: "deepl",
          baseURL: "https://api-free.deepl.com/v2",
          apiKey: "dl-key",
          model: "",
          customPrompt: "",
        },
      }),
    ])
    expect(dlResults).toEqual(["你好", "世界"])
    expect(deeplFetcher).toHaveBeenCalledOnce()
  })

  it("translates via OpenAI-compatible chat/completions", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ choices: [{ message: { content: "你好" } }] }),
    )
    const translator = new UserscriptTranslator(fetcher, undefined, { batchDelayMs: 0 })
    const result = await translator.translate("Hello", {
      ...DEFAULT_USERSCRIPT_CONFIG,
      translator: {
        provider: "openai",
        baseURL: "https://llm.example/v1/",
        apiKey: "test-key",
        model: "gpt-4o-mini",
        customPrompt: "",
      },
    })
    expect(result).toBe("你好")
    expect(fetcher).toHaveBeenCalledWith(
      "https://llm.example/v1/chat/completions",
      expect.objectContaining({ method: "POST" }),
    )
  })
})

describe("UserscriptTTS", () => {
  it("reuses custom Grok synthesis with forcedVoice and rate", async () => {
    const mp3 = new Uint8Array([0xff, 0xf3, 0xc4])
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response(mp3, { status: 200, headers: { "content-type": "audio/mpeg" } }),
    )
    const tts = new UserscriptTTS(fetcher)
    const result = await tts.synthesize(
      "Hello",
      {
        ...DEFAULT_USERSCRIPT_CONFIG,
        tts: {
          provider: "grok",
          baseURL: "https://grok.example/v1/",
          apiKey: "test-key",
          model: "grok-voice-latest",
          voice: "eve",
          rate: 20,
        },
      },
      { forcedVoice: "rex" },
    )
    expect(result.contentType).toBe("audio/mpeg")
    expect(new Uint8Array(result.audio)).toEqual(mp3)
    const init = fetcher.mock.calls[0]?.[1]
    expect(JSON.parse(typeof init?.body === "string" ? init.body : "{}")).toMatchObject({
      voice_id: "rex",
    })
  })
})
