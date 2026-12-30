// @vitest-environment jsdom
import type { ReactNode } from "react"
import type { TTSConfig } from "@/types/config/tts"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, cleanup, renderHook } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { detectLanguageMock, sendMessageMock } = vi.hoisted(() => ({
  detectLanguageMock: vi.fn<(text: string) => Promise<string | null>>(),
  sendMessageMock: vi.fn<(type: string, data?: any) => Promise<any>>(),
}))

vi.mock("@/utils/message", () => ({
  sendMessage: (type: string, data?: any) => sendMessageMock(type, data),
}))
vi.mock("@/utils/content/language", () => ({
  detectLanguage: (text: string) => detectLanguageMock(text),
}))
vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: { add: vi.fn<(options: unknown) => void>(), close: vi.fn<() => void>() },
}))

const { useTextToSpeech } = await import("../use-text-to-speech")

const ttsConfig = {
  defaultVoice: "en-US-DavisNeural",
  languageVoices: { nl: "nl-NL-MaartenNeural", en: "en-US-AvaNeural" },
  rate: 0,
  pitch: 0,
  volume: 0,
  useReadFrogVoice: false,
} as unknown as TTSConfig

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <Provider store={createStore()}>{children}</Provider>
    </QueryClientProvider>
  )
}

async function play(
  text: string,
  options?: Parameters<ReturnType<typeof useTextToSpeech>["play"]>[2],
) {
  const { result } = renderHook(() => useTextToSpeech(), { wrapper })
  await act(async () => {
    await result.current.play(text, ttsConfig, options).catch(() => {})
  })
}

function synthesizedVoice() {
  return sendMessageMock.mock.calls.find(([type]) => type === "ttsSynthesize")?.[1]?.voice
}

beforeEach(() => {
  sendMessageMock.mockImplementation(async (type) => {
    if (type === "ttsSynthesize")
      return { ok: true, audioBase64: "AAAA", contentType: "audio/mpeg" }
    if (type === "ttsPlaybackStart") return { ok: true }
    return undefined
  })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("useTextToSpeech languages", () => {
  it("reads in the language it is given, in that language's voice", async () => {
    await play("gezellig", { language: { language: "nl", source: "picked" } })

    expect(detectLanguageMock).not.toHaveBeenCalled()
    expect(synthesizedVoice()).toBe("nl-NL-MaartenNeural")
  })

  it("works the language out when the reading starts, when given a way to", async () => {
    await play("Collection", { language: async () => ({ language: "en", source: "context" }) })

    expect(synthesizedVoice()).toBe("en-US-AvaNeural")
  })

  it("leaves a reading to the default voice without a language", async () => {
    await play("gezellig", { language: { language: null, source: "fallback" } })

    expect(synthesizedVoice()).toBe("en-US-DavisNeural")
  })

  it("detects the language when given none", async () => {
    detectLanguageMock.mockResolvedValue("nl")

    await play("Het café is erg gezellig in de winter.")

    expect(detectLanguageMock).toHaveBeenCalledOnce()
    expect(synthesizedVoice()).toBe("nl-NL-MaartenNeural")
  })

  it("uses the forced voice for a voice sample", async () => {
    await play("Hello", { forcedVoice: "en-GB-SoniaNeural" })

    expect(synthesizedVoice()).toBe("en-GB-SoniaNeural")
  })
})
