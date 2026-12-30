// The UI locale list on its own, so code that only needs to know which
// languages exist does not load every translation (resources.ts imports all
// the locale files).

export const SUPPORTED_UI_LOCALES = ["zh-CN", "en"] as const

export type SupportedUiLocale = (typeof SUPPORTED_UI_LOCALES)[number]

export const DEFAULT_UI_LOCALE: SupportedUiLocale = "zh-CN"
