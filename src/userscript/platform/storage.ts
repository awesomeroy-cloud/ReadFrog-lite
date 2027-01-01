export type UserscriptTranslatorProvider = "google" | "deepl" | "openai" | "gemini" | "claude"
export type UserscriptDisplayMode = "bilingual" | "translationOnly"
export type UserscriptTranslationStyle = "border" | "underline" | "dimmed" | "highlight" | "plain"
export type UserscriptTTSProvider = "browser" | "gemini" | "grok" | "openai"

export interface UserscriptCustomAction {
  id: string
  name: string
  prompt: string
  enabled: boolean
}

export interface UserscriptConfig {
  targetLang: string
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
  customActions: UserscriptCustomAction[]
  subtitles: {
    enabled: boolean
    displayMode: UserscriptDisplayMode
    fontSize: number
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

export const DEFAULT_CUSTOM_ACTIONS: UserscriptCustomAction[] = [
  {
    id: "explain",
    name: "解释",
    prompt: "用简洁清晰的中文解释以下内容的含义、语境与关键点：\n\n{{text}}",
    enabled: true,
  },
  {
    id: "grammar",
    name: "语法分析",
    prompt: "分析以下句子的语法结构、关键词汇和搭配（使用简洁的中文）：\n\n{{text}}",
    enabled: true,
  },
  {
    id: "summarize",
    name: "总结",
    prompt: "用简洁的中文要点总结以下内容：\n\n{{text}}",
    enabled: true,
  },
]

export const USERSCRIPT_CONFIG_KEY = "read-frog-lite-config-v1"

export const DEFAULT_USERSCRIPT_CONFIG: UserscriptConfig = {
  targetLang: "zh-CN",
  displayMode: "bilingual",
  translationStyle: "border",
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
  customActions: structuredClone(DEFAULT_CUSTOM_ACTIONS),
  subtitles: {
    enabled: true,
    displayMode: "bilingual",
    fontSize: 20,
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

const VALID_TRANSLATORS = new Set<UserscriptTranslatorProvider>([
  "google",
  "deepl",
  "openai",
  "gemini",
  "claude",
])
const VALID_STYLES = new Set<UserscriptTranslationStyle>([
  "border",
  "underline",
  "dimmed",
  "highlight",
  "plain",
])
const VALID_TTS_PROVIDERS = new Set<UserscriptTTSProvider>(["browser", "gemini", "grok", "openai"])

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

function normalizeCustomActions(value: unknown): UserscriptCustomAction[] {
  if (!Array.isArray(value)) {
    return structuredClone(DEFAULT_CUSTOM_ACTIONS)
  }
  const out: UserscriptCustomAction[] = []
  for (let i = 0; i < value.length; i++) {
    const raw = value[i]
    if (!raw || typeof raw !== "object") continue
    const item = raw as Partial<UserscriptCustomAction>
    const name = typeof item.name === "string" ? item.name.trim() : ""
    const prompt = typeof item.prompt === "string" ? item.prompt.trim() : ""
    if (!name || !prompt) continue
    out.push({
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `action-${i + 1}`,
      name,
      prompt,
      enabled: typeof item.enabled === "boolean" ? item.enabled : true,
    })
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
    targetLang:
      typeof input.targetLang === "string" && input.targetLang.trim()
        ? input.targetLang.trim()
        : DEFAULT_USERSCRIPT_CONFIG.targetLang,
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
    customActions: normalizeCustomActions(input.customActions),
    subtitles: {
      enabled:
        typeof input.subtitles?.enabled === "boolean"
          ? input.subtitles.enabled
          : DEFAULT_USERSCRIPT_CONFIG.subtitles.enabled,
      displayMode:
        input.subtitles?.displayMode === "translationOnly" ||
        input.subtitles?.displayMode === "bilingual"
          ? input.subtitles.displayMode
          : DEFAULT_USERSCRIPT_CONFIG.subtitles.displayMode,
      fontSize: clampInt(
        input.subtitles?.fontSize,
        DEFAULT_USERSCRIPT_CONFIG.subtitles.fontSize,
        12,
        42,
      ),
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
