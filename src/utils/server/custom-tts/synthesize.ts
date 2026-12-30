import type { CustomTTSProvider } from "@/types/config/tts-providers"
import type {
  CustomTTSListVoicesRequest,
  CustomTTSListVoicesResponse,
  CustomTTSRequestConfig,
  CustomTTSVoiceOption,
  TTSSynthesizeResponse,
} from "@/types/tts-synthesize"
import { TTS_PRESET_VOICES, TTS_PROVIDER_DEFAULTS } from "@/types/config/tts-providers"
import { parsePcmSampleRate, pcmToWav } from "./wav"

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

const MAX_ERROR_BODY_CHARS = 500
const LOCAL_HOST_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i

export function normalizeTtsBaseUrl(
  baseURL: string | undefined,
  provider: CustomTTSProvider,
): string {
  const trimmed = baseURL?.trim().replace(/\/+$/, "")
  return trimmed || TTS_PROVIDER_DEFAULTS[provider].baseURL
}

export function normalizeGrokLanguage(lang?: string | null): string {
  const trimmed = lang?.trim()
  if (!trimmed) return "auto"
  const lower = trimmed.toLowerCase()
  if (lower === "auto") return "auto"
  if (lower.startsWith("zh")) return "zh"
  return lower.split("-")[0] || "auto"
}

export function ratePercentToOpenAISpeed(ratePercent: number): number {
  const clamped = Math.max(-100, Math.min(100, ratePercent))
  const raw = 1 + clamped / 100
  return Math.max(0.25, Math.min(4.0, Math.round(raw * 100) / 100))
}

function isLocalBaseUrl(url: string): boolean {
  return LOCAL_HOST_RE.test(url)
}

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

async function formatHttpError(response: Response): Promise<{ status: number; message: string }> {
  const rawText = (await response.text().catch(() => "")).trim()
  const truncated =
    rawText.length > MAX_ERROR_BODY_CHARS ? `${rawText.slice(0, MAX_ERROR_BODY_CHARS)}…` : rawText
  return {
    status: response.status,
    message: `HTTP ${response.status}: ${truncated || response.statusText || "Request failed"}`,
  }
}

function httpErrorToFailure(status: number, message: string): TTSSynthesizeResponse {
  return {
    ok: false,
    error: {
      code:
        status === 429
          ? "SYNTH_RATE_LIMITED"
          : status >= 500
            ? "SYNTH_SERVER_ERROR"
            : "SYNTH_REQUEST_FAILED",
      status,
      retryable: status === 429 || status >= 500,
      message,
    },
  }
}

export async function listCustomTTSVoices(
  params: CustomTTSListVoicesRequest,
  fetcher: FetchLike = globalThis.fetch,
): Promise<CustomTTSListVoicesResponse> {
  if (params.provider !== "grok") {
    return {
      ok: true,
      voices: TTS_PRESET_VOICES[params.provider].map((id) => ({ id, name: id })),
    }
  }

  const baseURL = normalizeTtsBaseUrl(params.baseURL, "grok")
  const apiKey = params.apiKey?.trim() ?? ""
  if (!apiKey && !isLocalBaseUrl(baseURL)) {
    return { ok: false, error: { message: "API Key is required to list Grok voices." } }
  }

  const model = params.model?.trim() || TTS_PROVIDER_DEFAULTS.grok.model
  const url = `${baseURL}/tts/voices?model=${encodeURIComponent(model)}`

  try {
    const response = await fetcher(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
    })
    if (!response.ok) {
      return { ok: false, error: await formatHttpError(response) }
    }

    const payload = (await response.json()) as {
      voices?: Array<{ voice_id?: string; id?: string; name?: string; language?: string }>
    }
    const voices: CustomTTSVoiceOption[] = []
    for (const entry of payload.voices ?? []) {
      const id = (entry.voice_id ?? entry.id ?? "").trim()
      if (!id) continue
      voices.push({
        id,
        name: entry.name?.trim() || id,
        ...(entry.language ? { language: entry.language } : {}),
      })
    }
    return { ok: true, voices }
  } catch (error) {
    return {
      ok: false,
      error: { message: error instanceof Error ? error.message : String(error) },
    }
  }
}

export async function synthesizeCustomTTS(
  params: { text: string; config: CustomTTSRequestConfig },
  fetcher: FetchLike = globalThis.fetch,
): Promise<TTSSynthesizeResponse> {
  const text = params.text.trim()
  if (!text) {
    return { ok: false, error: { code: "INVALID_TEXT", message: "Text cannot be empty." } }
  }

  const { provider } = params.config
  const defaults = TTS_PROVIDER_DEFAULTS[provider]
  const baseURL = normalizeTtsBaseUrl(params.config.baseURL, provider)
  const apiKey = params.config.apiKey?.trim() ?? ""
  const model = params.config.model?.trim() || defaults.model
  const voice = params.config.voice?.trim() || defaults.voice

  if (!apiKey && !isLocalBaseUrl(baseURL)) {
    return {
      ok: false,
      error: {
        code: "SYNTH_REQUEST_FAILED",
        message: `API Key is required for ${provider} TTS.`,
      },
    }
  }

  try {
    if (provider === "gemini") {
      const url = `${baseURL}/models/${encodeURIComponent(model)}:generateContent`
      const response = await fetcher(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { "x-goog-api-key": apiKey } : {}),
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: voice },
              },
            },
          },
        }),
      })
      if (!response.ok) {
        const err = await formatHttpError(response)
        return httpErrorToFailure(err.status, err.message)
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }>
          }
        }>
      }
      const inlineData = data.candidates?.[0]?.content?.parts?.find(
        (part) => part.inlineData?.data,
      )?.inlineData
      if (!inlineData?.data) {
        return {
          ok: false,
          error: {
            code: "SYNTH_REQUEST_FAILED",
            message: "Gemini TTS response did not include audio data.",
          },
        }
      }

      const rawBytes = decodeBase64(inlineData.data)
      const mimeType = inlineData.mimeType || "audio/L16;rate=24000"
      if (/^audio\/(?:l16|pcm)/i.test(mimeType)) {
        const wav = pcmToWav(rawBytes, parsePcmSampleRate(mimeType))
        return { ok: true, audio: toArrayBuffer(wav), contentType: "audio/wav" }
      }
      return { ok: true, audio: toArrayBuffer(rawBytes), contentType: mimeType }
    }

    if (provider === "grok") {
      const response = await fetcher(`${baseURL}/tts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model,
          text,
          voice_id: voice,
          language: normalizeGrokLanguage(params.config.language),
          output_format: { codec: "mp3" },
        }),
      })
      if (!response.ok) {
        const err = await formatHttpError(response)
        return httpErrorToFailure(err.status, err.message)
      }

      const audio = await response.arrayBuffer()
      if (audio.byteLength === 0) {
        return {
          ok: false,
          error: { code: "SYNTH_REQUEST_FAILED", message: "Grok TTS returned empty audio data." },
        }
      }
      return {
        ok: true,
        audio,
        contentType: response.headers.get("content-type") || "audio/mpeg",
      }
    }

    // OpenAI-compatible (/audio/speech)
    const speed =
      typeof params.config.speed === "number"
        ? Math.max(0.25, Math.min(4.0, params.config.speed))
        : undefined
    const response = await fetcher(`${baseURL}/audio/speech`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        input: text,
        voice,
        response_format: "mp3",
        ...(speed !== undefined ? { speed } : {}),
      }),
    })
    if (!response.ok) {
      const err = await formatHttpError(response)
      return httpErrorToFailure(err.status, err.message)
    }

    const audio = await response.arrayBuffer()
    if (audio.byteLength === 0) {
      return {
        ok: false,
        error: { code: "SYNTH_REQUEST_FAILED", message: "OpenAI TTS returned empty audio data." },
      }
    }
    return {
      ok: true,
      audio,
      contentType: response.headers.get("content-type") || "audio/mpeg",
    }
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "NETWORK_ERROR",
        retryable: true,
        message: error instanceof Error ? error.message : String(error),
      },
    }
  }
}
