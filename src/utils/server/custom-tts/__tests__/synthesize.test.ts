import { describe, expect, it, vi } from "vitest"
import {
  listCustomTTSVoices,
  normalizeGrokLanguage,
  normalizeTtsBaseUrl,
  ratePercentToOpenAISpeed,
  synthesizeCustomTTS,
} from "../synthesize"
import { parsePcmSampleRate, pcmToWav } from "../wav"

describe("custom TTS helpers", () => {
  it("strips trailing slashes and falls back to provider defaults", () => {
    expect(normalizeTtsBaseUrl("https://proxy.example/v1///", "grok")).toBe(
      "https://proxy.example/v1",
    )
    expect(normalizeTtsBaseUrl("   ", "gemini")).toBe(
      "https://generativelanguage.googleapis.com/v1beta",
    )
    expect(normalizeTtsBaseUrl(undefined, "openai")).toBe("https://api.openai.com/v1")
  })

  it("normalizes Grok language tags", () => {
    expect(normalizeGrokLanguage("zh-Hans")).toBe("zh")
    expect(normalizeGrokLanguage("zh-CN")).toBe("zh")
    expect(normalizeGrokLanguage("en-US")).toBe("en")
    expect(normalizeGrokLanguage(undefined)).toBe("auto")
    expect(normalizeGrokLanguage("")).toBe("auto")
  })

  it("maps rate percent to clamped OpenAI speed", () => {
    expect(ratePercentToOpenAISpeed(0)).toBe(1)
    expect(ratePercentToOpenAISpeed(50)).toBe(1.5)
    expect(ratePercentToOpenAISpeed(-100)).toBe(0.25)
    expect(ratePercentToOpenAISpeed(100)).toBe(2)
  })

  it("wraps raw PCM bytes into a valid RIFF/WAVE container", () => {
    expect(parsePcmSampleRate("audio/L16;codec=pcm;rate=24000")).toBe(24_000)
    expect(parsePcmSampleRate("audio/pcm")).toBe(24_000)
    const wav = pcmToWav(new Uint8Array([1, 2, 3, 4]), 16_000)
    expect(wav.byteLength).toBe(48)
    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe("RIFF")
    expect(new TextDecoder().decode(wav.slice(8, 12))).toBe("WAVE")
    expect(new DataView(wav.buffer).getUint32(24, true)).toBe(16_000)
  })
})

describe("listCustomTTSVoices", () => {
  it("fetches Grok voice list with Bearer auth", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({
        voices: [
          { voice_id: "eve", name: "Eve", language: "multilingual" },
          { voice_id: "ara", name: "Ara", language: "multilingual" },
        ],
      }),
    )

    const result = await listCustomTTSVoices(
      {
        provider: "grok",
        baseURL: "https://grok.example/v1/",
        apiKey: "test-key",
        model: "grok-voice-latest",
      },
      fetcher,
    )

    expect(fetcher).toHaveBeenCalledWith(
      "https://grok.example/v1/tts/voices?model=grok-voice-latest",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({ Authorization: "Bearer test-key" }),
      }),
    )
    expect(result).toEqual({
      ok: true,
      voices: [
        { id: "eve", name: "Eve", language: "multilingual" },
        { id: "ara", name: "Ara", language: "multilingual" },
      ],
    })
  })

  it("preserves raw HTTP errors when listing voices fails", async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response('{"error":"unauthorized"}', { status: 401 }),
    )

    const result = await listCustomTTSVoices(
      { provider: "grok", baseURL: "https://grok.example/v1", apiKey: "bad-key" },
      fetcher,
    )

    expect(result).toMatchObject({
      ok: false,
      error: {
        status: 401,
        message: expect.stringContaining("HTTP 401"),
      },
    })
    expect(result).toMatchObject({
      ok: false,
      error: {
        message: expect.stringContaining("unauthorized"),
      },
    })
  })
})

describe("synthesizeCustomTTS", () => {
  it("synthesizes Grok MP3 audio with normalized language and base URL", async () => {
    const mp3 = new Uint8Array([0x49, 0x44, 0x33, 0x03])
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response(mp3, { status: 200, headers: { "content-type": "audio/mpeg" } }),
    )

    const result = await synthesizeCustomTTS(
      {
        text: "你好世界",
        config: {
          provider: "grok",
          baseURL: "https://grok.example/v1/",
          apiKey: "test-key",
          voice: "eve",
          language: "zh-Hans",
        },
      },
      fetcher,
    )

    expect(fetcher).toHaveBeenCalledWith(
      "https://grok.example/v1/tts",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          model: "grok-voice-latest",
          text: "你好世界",
          voice_id: "eve",
          language: "zh",
          output_format: { codec: "mp3" },
        }),
      }),
    )
    expect(result.ok).toBe(true)
    expect(result).toMatchObject({ ok: true, contentType: "audio/mpeg" })
    const okResult = result as Extract<typeof result, { ok: true }>
    expect(new Uint8Array(okResult.audio)).toEqual(mp3)
  })

  it("converts Gemini inline PCM audio into WAV", async () => {
    const pcm = new Uint8Array([10, 20, 30, 40])
    const base64 = btoa(String.fromCharCode(...pcm))
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    data: base64,
                    mimeType: "audio/L16;codec=pcm;rate=24000",
                  },
                },
              ],
            },
          },
        ],
      }),
    )

    const result = await synthesizeCustomTTS(
      {
        text: "Hello Gemini",
        config: {
          provider: "gemini",
          apiKey: "gem-key",
          model: "gemini-2.5-flash-preview-tts",
          voice: "Kore",
        },
      },
      fetcher,
    )

    expect(fetcher).toHaveBeenCalledWith(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "x-goog-api-key": "gem-key" }),
      }),
    )
    expect(result).toMatchObject({ ok: true, contentType: "audio/wav" })
    const okResult = result as Extract<typeof result, { ok: true }>
    expect(new TextDecoder().decode(new Uint8Array(okResult.audio).slice(0, 4))).toBe("RIFF")
  })

  it("synthesizes OpenAI-compatible audio/speech with optional localhost empty key", async () => {
    const mp3 = new Uint8Array([1, 2, 3])
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response(mp3, { status: 200, headers: { "content-type": "audio/mpeg" } }),
    )

    const result = await synthesizeCustomTTS(
      {
        text: "Hello local",
        config: {
          provider: "openai",
          baseURL: "http://localhost:8880/v1/",
          model: "kokoro",
          voice: "af_heart",
          speed: 1.25,
        },
      },
      fetcher,
    )

    expect(fetcher).toHaveBeenCalledWith(
      "http://localhost:8880/v1/audio/speech",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          model: "kokoro",
          input: "Hello local",
          voice: "af_heart",
          response_format: "mp3",
          speed: 1.25,
        }),
      }),
    )
    expect(result.ok).toBe(true)
  })

  it("surfaces raw HTTP 404 errors verbatim", async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response("model not found", { status: 404 }),
    )

    const result = await synthesizeCustomTTS(
      {
        text: "Hello",
        config: { provider: "openai", apiKey: "sk-test" },
      },
      fetcher,
    )

    expect(result).toMatchObject({
      ok: false,
      error: {
        status: 404,
        message: "HTTP 404: model not found",
      },
    })
  })
})
