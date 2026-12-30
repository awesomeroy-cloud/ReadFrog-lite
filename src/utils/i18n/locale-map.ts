import type { SupportedUiLocale } from "./resources"
import type { UiLanguage } from "@/types/config/config"
import { browser } from "#imports"
import { DEFAULT_UI_LOCALE, SUPPORTED_UI_LOCALES } from "./resources"

const SUPPORTED = new Set<string>(SUPPORTED_UI_LOCALES)

export function resolveUiLocale(uiLanguage: UiLanguage): SupportedUiLocale {
  if (uiLanguage !== "auto") {
    return uiLanguage
  }
  return resolveBrowserLocale()
}

function resolveBrowserLocale(): SupportedUiLocale {
  let uiLanguage: string
  try {
    uiLanguage = browser.i18n.getUILanguage()
  } catch {
    return DEFAULT_UI_LOCALE
  }

  const lower = uiLanguage.toLowerCase()
  const [prefix] = lower.split("-")

  if (prefix === "zh") {
    return "zh-CN"
  }

  const exact = SUPPORTED_UI_LOCALES.find((locale) => locale.toLowerCase() === lower)
  if (exact) {
    return exact
  }

  if (prefix && SUPPORTED.has(prefix)) {
    return prefix as SupportedUiLocale
  }

  return DEFAULT_UI_LOCALE
}
