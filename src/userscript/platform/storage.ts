import type { LanguageTag } from "@read-frog/definitions"
import type { ProvidersConfig } from "@read-frog/providers"
import type { Config } from "@/types/config/config"
import type { TranslationNodeStylePreset } from "@/types/config/translate"
import { GOOGLE_TRANSLATE_PROVIDER_ID } from "@read-frog/providers"

export type UserscriptTranslatorProvider = "google" | "deepl" | "openai" | "gemini" | "claude"
export type UserscriptDisplayMode = "bilingual" | "translationOnly"
export type UserscriptTranslationStyle = TranslationNodeStylePreset
export type UserscriptTTSProvider = "browser" | "gemini" | "grok" | "openai"

export interface UserscriptConfig {
  targetLang: LanguageTag
  displayMode: UserscriptDisplayMode
  translationStyle: UserscriptTranslationStyle
  selectionToolbarEnabled: boolean
  floatingBallEnabled: boolean
  skipSameLanguage: boolean
  concurrency: number
  batchMaxChars: number
  autoTranslateSites: string[]
  blacklistSites: string[]
  translator: {
    provider: UserscriptTranslatorProvider
    baseURL: string
    apiKey: string
    model: string
    customPrompt: string
  }
  tts: {
    provider: UserscriptTTSProvider
    baseURL: string
    apiKey: string
    model: string
    voice: string
    rate: number
  }
}

export const TRANSLATOR_PROVIDER_DEFAULTS: Record<
  UserscriptTranslatorProvider,
  { baseURL: string; model: string }
> = {
  google: { baseURL: "", model: "" },
  deepl: { baseURL: "https://api-free.deepl.com/v2", model: "" },
  openai: { baseURL: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  gemini: {
    baseURL: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-2.5-flash",
  },
  claude: { baseURL: "https://api.anthropic.com/v1", model: "claude-sonnet-4-20250514" },
}

export const USERSCRIPT_TRANSLATION_STYLES: ReadonlyArray<{
  value: UserscriptTranslationStyle
  label: string
}> = [
  { value: "default", label: "默认样式" },
  { value: "textColor", label: "文字高亮色" },
  { value: "blockquote", label: "左侧竖线" },
  { value: "weakened", label: "柔和弱化" },
  { value: "dashedLine", label: "虚线下划线" },
  { value: "border", label: "边框" },
  { value: "background", label: "背景色高亮" },
  { value: "blur", label: "模糊学习（悬停显现）" },
]

export const USERSCRIPT_CONFIG_KEY = "read-frog-lite-config-v1"
export const USERSCRIPT_CUSTOM_PROVIDER_ID = "userscript-custom-translator"

export const DEFAULT_USERSCRIPT_CONFIG: UserscriptConfig = {
  targetLang: "zh-Hans",
  displayMode: "bilingual",
  translationStyle: "textColor",
  selectionToolbarEnabled: true,
  floatingBallEnabled: true,
  skipSameLanguage: true,
  concurrency: 6,
  batchMaxChars: 2200,
  autoTranslateSites: [],
  blacklistSites: [],
  translator: {
    provider: "google",
    baseURL: "https://api.openai.com/v1",
    apiKey: "",
    model: "gpt-4o-mini",
    customPrompt: "",
  },
  tts: {
    provider: "browser",
    baseURL: "",
    apiKey: "",
    model: "",
    voice: "",
    rate: 0,
  },
}

const VALID_TRANSLATORS = new Set<string>(["google", "deepl", "openai", "gemini", "claude"])
const VALID_STYLES = new Set<string>(USERSCRIPT_TRANSLATION_STYLES.map((item) => item.value))
const VALID_TTS_PROVIDERS = new Set<string>(["browser", "gemini", "grok", "openai"])

function normalizeTargetLang(raw: unknown): LanguageTag {
  if (typeof raw !== "string" || !raw.trim()) return DEFAULT_USERSCRIPT_CONFIG.targetLang
  const trimmed = raw.trim()
  if (trimmed === "zh-CN" || trimmed === "zh") return "zh-Hans"
  if (trimmed === "zh-TW" || trimmed === "zh-HK") return "zh-Hant"
  return trimmed as LanguageTag
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, Math.round(num)))
}

function normalizeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== "string") continue
    const trimmed = item.trim().toLowerCase()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

export function mergeUserscriptConfig(raw: unknown): UserscriptConfig {
  if (!raw || typeof raw !== "object") {
    return structuredClone(DEFAULT_USERSCRIPT_CONFIG)
  }
  const input = raw as Partial<UserscriptConfig>
  const trProvider =
    typeof input.translator?.provider === "string" &&
    VALID_TRANSLATORS.has(input.translator.provider)
      ? input.translator.provider
      : DEFAULT_USERSCRIPT_CONFIG.translator.provider

  const style =
    typeof input.translationStyle === "string" && VALID_STYLES.has(input.translationStyle)
      ? input.translationStyle
      : DEFAULT_USERSCRIPT_CONFIG.translationStyle

  const ttsProvider =
    typeof input.tts?.provider === "string" && VALID_TTS_PROVIDERS.has(input.tts.provider)
      ? input.tts.provider
      : DEFAULT_USERSCRIPT_CONFIG.tts.provider

  return {
    targetLang: normalizeTargetLang(input.targetLang),
    displayMode:
      input.displayMode === "translationOnly" || input.displayMode === "bilingual"
        ? input.displayMode
        : DEFAULT_USERSCRIPT_CONFIG.displayMode,
    translationStyle: style,
    selectionToolbarEnabled:
      typeof input.selectionToolbarEnabled === "boolean"
        ? input.selectionToolbarEnabled
        : DEFAULT_USERSCRIPT_CONFIG.selectionToolbarEnabled,
    floatingBallEnabled:
      typeof input.floatingBallEnabled === "boolean"
        ? input.floatingBallEnabled
        : DEFAULT_USERSCRIPT_CONFIG.floatingBallEnabled,
    skipSameLanguage:
      typeof input.skipSameLanguage === "boolean"
        ? input.skipSameLanguage
        : DEFAULT_USERSCRIPT_CONFIG.skipSameLanguage,
    concurrency: clampInt(input.concurrency, DEFAULT_USERSCRIPT_CONFIG.concurrency, 1, 16),
    batchMaxChars: clampInt(
      input.batchMaxChars,
      DEFAULT_USERSCRIPT_CONFIG.batchMaxChars,
      300,
      6000,
    ),
    autoTranslateSites: normalizeStringList(input.autoTranslateSites),
    blacklistSites: normalizeStringList(input.blacklistSites),
    translator: {
      provider: trProvider,
      baseURL:
        typeof input.translator?.baseURL === "string"
          ? input.translator.baseURL.trim().replace(/\/+$/, "")
          : DEFAULT_USERSCRIPT_CONFIG.translator.baseURL,
      apiKey: typeof input.translator?.apiKey === "string" ? input.translator.apiKey : "",
      model:
        typeof input.translator?.model === "string" && input.translator.model.trim()
          ? input.translator.model.trim()
          : DEFAULT_USERSCRIPT_CONFIG.translator.model,
      customPrompt:
        typeof input.translator?.customPrompt === "string" ? input.translator.customPrompt : "",
    },
    tts: {
      provider: ttsProvider,
      baseURL:
        typeof input.tts?.baseURL === "string" ? input.tts.baseURL.trim().replace(/\/+$/, "") : "",
      apiKey: typeof input.tts?.apiKey === "string" ? input.tts.apiKey : "",
      model: typeof input.tts?.model === "string" ? input.tts.model.trim() : "",
      voice: typeof input.tts?.voice === "string" ? input.tts.voice.trim() : "",
      rate: clampInt(input.tts?.rate, DEFAULT_USERSCRIPT_CONFIG.tts.rate, -50, 100),
    },
  }
}

function buildExtensionProviders(config: UserscriptConfig): {
  providersConfig: ProvidersConfig
  providerId: string
} {
  const googleProvider = {
    id: GOOGLE_TRANSLATE_PROVIDER_ID,
    name: "Google Translate",
    enabled: true,
    provider: "google-translate" as const,
  }

  if (config.translator.provider === "google") {
    return { providersConfig: [googleProvider], providerId: GOOGLE_TRANSLATE_PROVIDER_ID }
  }

  if (config.translator.provider === "deepl") {
    const customProvider = {
      id: USERSCRIPT_CUSTOM_PROVIDER_ID,
      name: "DeepL",
      enabled: true,
      provider: "deepl" as const,
      apiKey: config.translator.apiKey || "userscript-key",
    }
    return {
      providersConfig: [googleProvider, customProvider],
      providerId: USERSCRIPT_CUSTOM_PROVIDER_ID,
    }
  }

  const defaults = TRANSLATOR_PROVIDER_DEFAULTS[config.translator.provider]
  const baseURL = config.translator.baseURL || defaults.baseURL
  const model = config.translator.model || defaults.model
  const customProvider = {
    id: USERSCRIPT_CUSTOM_PROVIDER_ID,
    name: "Userscript LLM",
    enabled: true,
    provider: "openai-compatible" as const,
    baseURL,
    apiKey: config.translator.apiKey || "localhost",
    model: {
      model: "use-custom-model" as const,
      isCustomModel: true,
      customModel: model,
    },
  }

  return {
    providersConfig: [googleProvider, customProvider],
    providerId: USERSCRIPT_CUSTOM_PROVIDER_ID,
  }
}

export function toExtensionConfig(config: UserscriptConfig): Config {
  const { providersConfig, providerId } = buildExtensionProviders(config)
  const raw = {
    language: {
      sourceCode: "auto" as const,
      targetCode: config.targetLang,
      level: "intermediate" as const,
    },
    providersConfig,
    pageTranslation: {
      enabled: true,
      providerId,
      mode: config.displayMode,
      modeShortcut: "",
      node: {
        enabled: false,
        hotkey: "control" as const,
        shortcut: "",
        forceRetranslation: false,
      },
      page: {
        range: "all" as const,
        translateTitle: true,
        autoTranslatePatterns: config.autoTranslateSites,
        neverAutoTranslatePatterns: config.blacklistSites,
        autoTranslateLanguages: [],
        shortcut: "",
        preload: {
          margin: 600,
          threshold: 0.1,
        },
        minCharactersPerNode: 0,
        minWordsPerNode: 0,
        enableTargetLanguageSkip: config.skipSameLanguage,
        skipLanguages: [],
      },
      enableAIContentAware: false,
      customPromptsConfig: {
        promptId: null,
        patterns: [],
      },
      requestQueueConfig: {
        capacity: config.concurrency,
        rate: config.concurrency,
        timeoutMs: 30_000,
      },
      batchQueueConfig: {
        maxCharactersPerBatch: config.batchMaxChars,
        maxItemsPerBatch: 16,
      },
      translationNodeStyle: {
        preset: config.translationStyle,
        isCustom: false,
        customCSS: null,
      },
    },
    languageDetection: {
      mode: "basic" as const,
    },
    siteControl: {
      mode: "blacklist" as const,
      patterns: config.blacklistSites,
    },
    siteRules: {
      userRules: [],
      disabledRuleIds: [],
    },
    glossary: {
      enabled: false,
    },
  }
  return raw as unknown as Config
}

export function loadUserscriptConfig(): UserscriptConfig {
  try {
    if (typeof GM_getValue === "function") {
      const stored = GM_getValue<unknown>(USERSCRIPT_CONFIG_KEY, null)
      return mergeUserscriptConfig(stored)
    }
    const raw = globalThis.localStorage?.getItem(USERSCRIPT_CONFIG_KEY)
    return raw ? mergeUserscriptConfig(JSON.parse(raw)) : structuredClone(DEFAULT_USERSCRIPT_CONFIG)
  } catch {
    return structuredClone(DEFAULT_USERSCRIPT_CONFIG)
  }
}

export function saveUserscriptConfig(config: UserscriptConfig): UserscriptConfig {
  const normalized = mergeUserscriptConfig(config)
  if (typeof GM_setValue === "function") {
    GM_setValue(USERSCRIPT_CONFIG_KEY, normalized)
    return normalized
  }
  globalThis.localStorage?.setItem(USERSCRIPT_CONFIG_KEY, JSON.stringify(normalized))
  return normalized
}

export function subscribeUserscriptConfig(listener: (next: UserscriptConfig) => void): void {
  if (typeof GM_addValueChangeListener !== "function") return
  GM_addValueChangeListener(USERSCRIPT_CONFIG_KEY, (_name, _oldVal, newVal, remote) => {
    if (!remote) return
    listener(mergeUserscriptConfig(newVal))
  })
}

export function matchesSiteRule(hostname: string, patterns: string[]): boolean {
  const host = hostname.trim().toLowerCase()
  if (!host) return false
  for (const raw of patterns) {
    const pattern = raw.trim().toLowerCase()
    if (!pattern) continue
    if (pattern.startsWith("*.")) {
      const suffix = pattern.slice(2)
      if (host === suffix || host.endsWith(`.${suffix}`)) return true
      continue
    }
    if (pattern.includes("*")) {
      const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")
      if (new RegExp(`^${escaped}$`).test(host)) return true
      continue
    }
    if (host === pattern || host.endsWith(`.${pattern}`)) return true
  }
  return false
}

export function exportUserscriptConfigJson(config: UserscriptConfig): string {
  return JSON.stringify(mergeUserscriptConfig(config), null, 2)
}

export function importUserscriptConfigJson(jsonText: string): UserscriptConfig {
  const parsed: unknown = JSON.parse(jsonText)
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("配置 JSON 格式无效：需要一个对象")
  }
  return mergeUserscriptConfig(parsed)
}
