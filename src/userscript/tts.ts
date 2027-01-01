import type { UserscriptConfig } from "./platform/storage"
import type { CustomTTSProvider } from "@/types/config/tts-providers"
import type { CustomTTSListVoicesResponse } from "@/types/tts-synthesize"
import type { FetchLike } from "@/utils/server/custom-tts/synthesize"
import {
  listCustomTTSVoices,
  ratePercentToOpenAISpeed,
  synthesizeCustomTTS,
} from "@/utils/server/custom-tts/synthesize"
import { splitTextByUtf8Bytes } from "@/utils/server/edge-tts/chunk"
import { gmFetch } from "./platform/http"

export class UserscriptTTS {
  private audioEl: HTMLAudioElement | null = null
  private currentUrl: string | null = null
  private runId = 0

  constructor(private readonly fetcher: FetchLike = gmFetch) {}

  stop() {
    this.runId++
    if (this.audioEl) {
      this.audioEl.pause()
      this.audioEl.src = ""
      this.audioEl = null
    }
    if (this.currentUrl) {
      URL.revokeObjectURL(this.currentUrl)
      this.currentUrl = null
    }
    globalThis.speechSynthesis?.cancel()
  }

  listVoices(config: UserscriptConfig): Promise<CustomTTSListVoicesResponse> {
    if (config.tts.provider === "browser") {
      return Promise.resolve({ ok: true, voices: [] })
    }
    return listCustomTTSVoices(
      {
        provider: config.tts.provider,
        baseURL: config.tts.baseURL,
        apiKey: config.tts.apiKey,
        model: config.tts.model,
      },
      this.fetcher,
    )
  }

  async synthesize(
    text: string,
    config: UserscriptConfig,
    options?: { forcedVoice?: string },
  ): Promise<{ audio: ArrayBuffer; contentType: string }> {
    const provider = config.tts.provider as CustomTTSProvider
    const result = await synthesizeCustomTTS(
      {
        text,
        config: {
          provider,
          baseURL: config.tts.baseURL,
          apiKey: config.tts.apiKey,
          model: config.tts.model,
          voice: options?.forcedVoice?.trim() || config.tts.voice,
          language: "auto",
          speed: ratePercentToOpenAISpeed(config.tts.rate),
        },
      },
      this.fetcher,
    )
    if (!result.ok) {
      throw new Error(result.error.message)
    }
    return { audio: result.audio, contentType: result.contentType }
  }

  async play(
    text: string,
    config: UserscriptConfig,
    options?: { forcedVoice?: string },
  ): Promise<void> {
    this.stop()
    const currentRun = this.runId
    const trimmed = text.trim()
    if (!trimmed) return

    if (config.tts.provider === "browser") {
      await this.playBrowserSpeech(trimmed, config.tts.rate, currentRun)
      return
    }

    const chunks = splitTextByUtf8Bytes(trimmed)
    for (let i = 0; i < chunks.length; i++) {
      if (currentRun !== this.runId) return
      const currentPromise = this.synthesize(chunks[i]!, config, options)
      const nextPromise =
        i + 1 < chunks.length ? this.synthesize(chunks[i + 1]!, config, options) : null
      void nextPromise?.catch(() => {})
      const chunk = await currentPromise
      if (currentRun !== this.runId) return
      await this.playBuffer(chunk.audio, chunk.contentType, currentRun)
      if (nextPromise) await nextPromise
    }
  }

  private playBuffer(audio: ArrayBuffer, contentType: string, runId: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (runId !== this.runId) {
        resolve()
        return
      }
      const blob = new Blob([audio], { type: contentType || "audio/mpeg" })
      const url = URL.createObjectURL(blob)
      const audioEl = new Audio(url)
      this.currentUrl = url
      this.audioEl = audioEl

      const cleanup = () => {
        if (this.currentUrl === url) {
          URL.revokeObjectURL(url)
          this.currentUrl = null
        }
        if (this.audioEl === audioEl) {
          this.audioEl = null
        }
      }

      audioEl.onended = () => {
        cleanup()
        resolve()
      }
      audioEl.onerror = () => {
        cleanup()
        reject(new Error("Audio playback failed"))
      }
      audioEl.play().catch((err) => {
        cleanup()
        reject(err instanceof Error ? err : new Error(String(err)))
      })
    })
  }

  private playBrowserSpeech(text: string, ratePercent: number, runId: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const synth = globalThis.speechSynthesis
      if (!synth) {
        reject(new Error("Browser speechSynthesis is not available"))
        return
      }
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.rate = Math.max(0.5, Math.min(2.0, 1 + ratePercent / 100))
      utterance.onend = () => resolve()
      utterance.onerror = (event) => {
        if (runId !== this.runId) {
          resolve()
          return
        }
        reject(new Error(`Speech synthesis error: ${event.error}`))
      }
      synth.speak(utterance)
    })
  }
}
