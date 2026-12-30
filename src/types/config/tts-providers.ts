export const TTS_PROVIDERS = ["edge", "gemini", "grok", "openai"] as const
export type TTSProvider = (typeof TTS_PROVIDERS)[number]

export const CUSTOM_TTS_PROVIDERS = ["gemini", "grok", "openai"] as const
export type CustomTTSProvider = (typeof CUSTOM_TTS_PROVIDERS)[number]

export const TTS_PROVIDER_DEFAULTS: Record<
  CustomTTSProvider,
  { baseURL: string; model: string; voice: string }
> = {
  gemini: {
    baseURL: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-2.5-flash-preview-tts",
    voice: "Kore",
  },
  grok: {
    baseURL: "https://api.x.ai/v1",
    model: "grok-voice-latest",
    voice: "eve",
  },
  openai: {
    baseURL: "https://api.openai.com/v1",
    model: "gpt-4o-mini-tts",
    voice: "alloy",
  },
}

export const TTS_RECOMMENDED_MODELS: Record<CustomTTSProvider, readonly string[]> = {
  gemini: [
    "gemini-2.5-flash-preview-tts",
    "gemini-2.5-pro-preview-tts",
    "gemini-3.8-flash-lite-tts",
    "gemini-3.8-flash-tts",
  ],
  grok: ["grok-voice-latest"],
  openai: ["gpt-4o-mini-tts", "tts-1", "tts-1-hd"],
}

export const TTS_PRESET_VOICES: Record<CustomTTSProvider, readonly string[]> = {
  gemini: ["Kore", "Puck", "Zephyr", "Aoede", "Charon", "Fenrir", "Leda", "Orus"],
  grok: ["eve", "ara", "leo", "rex", "sal"],
  openai: [
    "alloy",
    "ash",
    "ballad",
    "coral",
    "echo",
    "fable",
    "nova",
    "onyx",
    "sage",
    "shimmer",
    "verse",
  ],
}
