export type UserscriptTranslatorProvider = "google" | "openai"
export type UserscriptDisplayMode = "bilingual" | "translationOnly"
export type UserscriptTTSProvider = "browser" | "gemini" | "grok" | "openai"

export interface UserscriptConfig {
  targetLang: string
  displayMode: UserscriptDisplayMode
  selectionToolbarEnabled: boolean
  translator: {
    provider: UserscriptTranslatorProvider
    baseURL: string
    apiKey: string
    model: string
  }
  tts: {
    provider: UserscriptTTSProvider
    baseURL: string
    apiKey: string
    model: string
    voice: string
  }
}

export const USERSCRIPT_CONFIG_KEY = "read-frog-lite-config-v1"

export const DEFAULT_USERSCRIPT_CONFIG: UserscriptConfig = {
  targetLang: "zh-CN",
  displayMode: "bilingual",
  selectionToolbarEnabled: true,
  translator: {
    provider: "google",
    baseURL: "https://api.openai.com/v1",
    apiKey: "",
    model: "gpt-4o-mini",
  },
  tts: {
    provider: "browser",
    baseURL: "",
    apiKey: "",
    model: "",
    voice: "",
  },
}

function mergeConfig(raw: unknown): UserscriptConfig {
  if (!raw || typeof raw !== "object") {
    return structuredClone(DEFAULT_USERSCRIPT_CONFIG)
  }
  const input = raw as Partial<UserscriptConfig>
  return {
    targetLang:
      typeof input.targetLang === "string" && input.targetLang.trim()
        ? input.targetLang.trim()
        : DEFAULT_USERSCRIPT_CONFIG.targetLang,
    displayMode:
      input.displayMode === "translationOnly" || input.displayMode === "bilingual"
        ? input.displayMode
        : DEFAULT_USERSCRIPT_CONFIG.displayMode,
    selectionToolbarEnabled:
      typeof input.selectionToolbarEnabled === "boolean"
        ? input.selectionToolbarEnabled
        : DEFAULT_USERSCRIPT_CONFIG.selectionToolbarEnabled,
    translator: {
      provider:
        input.translator?.provider === "openai" || input.translator?.provider === "google"
          ? input.translator.provider
          : DEFAULT_USERSCRIPT_CONFIG.translator.provider,
      baseURL:
        typeof input.translator?.baseURL === "string"
          ? input.translator.baseURL.trim().replace(/\/+$/, "")
          : DEFAULT_USERSCRIPT_CONFIG.translator.baseURL,
      apiKey: typeof input.translator?.apiKey === "string" ? input.translator.apiKey : "",
      model:
        typeof input.translator?.model === "string" && input.translator.model.trim()
          ? input.translator.model.trim()
          : DEFAULT_USERSCRIPT_CONFIG.translator.model,
    },
    tts: {
      provider:
        input.tts?.provider === "gemini" ||
        input.tts?.provider === "grok" ||
        input.tts?.provider === "openai" ||
        input.tts?.provider === "browser"
          ? input.tts.provider
          : DEFAULT_USERSCRIPT_CONFIG.tts.provider,
      baseURL:
        typeof input.tts?.baseURL === "string" ? input.tts.baseURL.trim().replace(/\/+$/, "") : "",
      apiKey: typeof input.tts?.apiKey === "string" ? input.tts.apiKey : "",
      model: typeof input.tts?.model === "string" ? input.tts.model.trim() : "",
      voice: typeof input.tts?.voice === "string" ? input.tts.voice.trim() : "",
    },
  }
}

export function loadUserscriptConfig(): UserscriptConfig {
  try {
    if (typeof GM_getValue === "function") {
      const stored = GM_getValue<unknown>(USERSCRIPT_CONFIG_KEY, null)
      return mergeConfig(stored)
    }
    const raw = globalThis.localStorage?.getItem(USERSCRIPT_CONFIG_KEY)
    return raw ? mergeConfig(JSON.parse(raw)) : structuredClone(DEFAULT_USERSCRIPT_CONFIG)
  } catch {
    return structuredClone(DEFAULT_USERSCRIPT_CONFIG)
  }
}

export function saveUserscriptConfig(config: UserscriptConfig): UserscriptConfig {
  const normalized = mergeConfig(config)
  if (typeof GM_setValue === "function") {
    GM_setValue(USERSCRIPT_CONFIG_KEY, normalized)
    return normalized
  }
  globalThis.localStorage?.setItem(USERSCRIPT_CONFIG_KEY, JSON.stringify(normalized))
  return normalized
}
