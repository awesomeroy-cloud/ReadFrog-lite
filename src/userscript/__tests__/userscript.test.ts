// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { shouldTranslateElement, UserscriptPageTranslator } from "../page-translator"
import { gmFetch, gmStream } from "../platform/http"
import {
  DEFAULT_USERSCRIPT_CONFIG,
  exportUserscriptConfigJson,
  importUserscriptConfigJson,
  loadUserscriptConfig,
  matchesSiteRule,
  saveUserscriptConfig,
  USERSCRIPT_CONFIG_KEY,
} from "../platform/storage"
import { UserscriptTranslator } from "../translator"
import { UserscriptTTS } from "../tts"

afterEach(() => {
  localStorage.clear()
  document.body.innerHTML = ""
  vi.unstubAllGlobals()
})

describe("userscript storage", () => {
  it("returns defaults and persists normalized config", () => {
    expect(loadUserscriptConfig()).toEqual(DEFAULT_USERSCRIPT_CONFIG)
    saveUserscriptConfig({
      ...DEFAULT_USERSCRIPT_CONFIG,
      targetLang: "en",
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
    expect(loaded.targetLang).toBe("en")
    expect(loaded.concurrency).toBe(16)
    expect(loaded.batchMaxChars).toBe(300)
    expect(loaded.tts.baseURL).toBe("https://grok.example/v1")
    expect(loaded.tts.rate).toBe(25)
    expect(localStorage.getItem(USERSCRIPT_CONFIG_KEY)).toBeTruthy()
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

describe("gmFetch & gmStream adapters", () => {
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

  it("streams incremental text deltas via onprogress", async () => {
    const gmMock = vi.fn<
      (details: { onprogress?: (res: unknown) => void; onload?: (res: unknown) => void }) => {
        abort: () => void
      }
    >((details) => {
      details.onprogress?.({
        status: 200,
        statusText: "OK",
        responseHeaders: "",
        responseText: "data: a\n",
      })
      details.onprogress?.({
        status: 200,
        statusText: "OK",
        responseHeaders: "",
        responseText: "data: a\ndata: b\n",
      })
      details.onload?.({
        status: 200,
        statusText: "OK",
        responseHeaders: "",
        responseText: "data: a\ndata: b\n",
      })
      return { abort: vi.fn<() => void>() }
    })
    vi.stubGlobal("GM_xmlhttpRequest", gmMock)

    const deltas: string[] = []
    await gmStream("https://example.com/stream", { method: "POST" }, (delta) => deltas.push(delta))
    expect(deltas).toEqual(["data: a\n", "data: b\n"])
  })
})

describe("UserscriptTranslator", () => {
  it("translates via Google Translate and caches the result", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json([[["你好世界", "Hello world"]]]))
    const translator = new UserscriptTranslator(fetcher, undefined, { batchDelayMs: 0 })

    const first = await translator.translate("Hello world", DEFAULT_USERSCRIPT_CONFIG)
    const second = await translator.translate("Hello world", DEFAULT_USERSCRIPT_CONFIG)
    expect(first).toBe("你好世界")
    expect(second).toBe("你好世界")
    expect(fetcher).toHaveBeenCalledOnce()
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

describe("UserscriptPageTranslator", () => {
  it("injects bilingual translation, skips same-language, and restores cleanly", async () => {
    document.body.innerHTML = `<article><p id="p1">Hello world</p><p id="p2">这是一段已经为中文的段落内容</p><pre><code>const x = 1</code></pre></article>`
    const p1 = document.getElementById("p1")!
    const p2 = document.getElementById("p2")!
    expect(shouldTranslateElement(p1)).toBe(true)
    expect(shouldTranslateElement(document.querySelector("code")!)).toBe(false)

    const translator = new UserscriptTranslator(
      vi.fn<typeof fetch>(async () => Response.json([[["你好世界", "Hello world"]]])),
      undefined,
      { batchDelayMs: 0 },
    )
    const page = new UserscriptPageTranslator(translator, () => ({
      ...DEFAULT_USERSCRIPT_CONFIG,
      translationStyle: "highlight",
    }))
    page.start()
    await new Promise((resolve) => setTimeout(resolve, 40))

    const trans = p1.querySelector(".rf-us-translation")
    expect(trans?.textContent).toBe("你好世界")
    expect(trans?.getAttribute("data-rf-us-style")).toBe("highlight")
    expect(p2.querySelector(".rf-us-translation")).toBeNull()
    expect(p2.getAttribute("data-rf-us-translated")).toBe("skipped")

    page.restore()
    expect(p1.querySelector(".rf-us-translation")).toBeNull()
    expect(p1.textContent).toBe("Hello world")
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
    expect(fetcher).toHaveBeenCalledWith(
      "https://grok.example/v1/tts",
      expect.objectContaining({ method: "POST" }),
    )
  })
})
