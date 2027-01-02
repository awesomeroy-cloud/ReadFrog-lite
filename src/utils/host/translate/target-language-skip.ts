import type { LanguageTag } from "@read-frog/definitions"
import type { Config } from "@/types/config/config"
import { isSameLanguage } from "@read-frog/definitions"
import { detectLanguage } from "@/utils/content/language"
import { prepareTranslationText } from "./text-preparation"

export const MIN_LENGTH_FOR_TARGET_LANG_DETECTION = 50

const HAN_RE = /\p{Script=Han}/u
const JAPANESE_SCRIPT_RE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u
const HANGUL_RE = /\p{Script=Hangul}/u
const CYRILLIC_RE = /\p{Script=Cyrillic}/u
const ARABIC_RE = /\p{Script=Arabic}/u
const GREEK_RE = /\p{Script=Greek}/u
const HEBREW_RE = /\p{Script=Hebrew}/u
const THAI_RE = /\p{Script=Thai}/u
const DEVANAGARI_RE = /\p{Script=Devanagari}/u
const LATIN_RE = /[A-Za-z]/

const REQUIRED_SCRIPT_BY_BASE_LANG: Readonly<Record<string, RegExp>> = {
  zh: HAN_RE,
  ja: JAPANESE_SCRIPT_RE,
  ko: HANGUL_RE,
  ru: CYRILLIC_RE,
  uk: CYRILLIC_RE,
  bg: CYRILLIC_RE,
  be: CYRILLIC_RE,
  mk: CYRILLIC_RE,
  kk: CYRILLIC_RE,
  ky: CYRILLIC_RE,
  ar: ARABIC_RE,
  fa: ARABIC_RE,
  ur: ARABIC_RE,
  ps: ARABIC_RE,
  el: GREEK_RE,
  he: HEBREW_RE,
  th: THAI_RE,
  hi: DEVANAGARI_RE,
  mr: DEVANAGARI_RE,
  ne: DEVANAGARI_RE,
  en: LATIN_RE,
  fr: LATIN_RE,
  de: LATIN_RE,
  es: LATIN_RE,
  pt: LATIN_RE,
  it: LATIN_RE,
  nl: LATIN_RE,
  sv: LATIN_RE,
  no: LATIN_RE,
  nb: LATIN_RE,
  da: LATIN_RE,
  fi: LATIN_RE,
  pl: LATIN_RE,
  cs: LATIN_RE,
  sk: LATIN_RE,
  hu: LATIN_RE,
  ro: LATIN_RE,
  tr: LATIN_RE,
  id: LATIN_RE,
  ms: LATIN_RE,
  vi: LATIN_RE,
  tl: LATIN_RE,
  sw: LATIN_RE,
}

/**
 * Fast O(n) Unicode-script pre-check: returns false only when `text` contains
 * zero characters from the script required by `languageTag`, making it
 * impossible for `text` to be written in that language. Avoids running 180-lang
 * trigram scoring (`franc`) on cross-script paragraphs (e.g. English text when
 * translating into Chinese).
 */
export function couldTextBeLanguage(text: string, languageTag: LanguageTag): boolean {
  const dashIdx = languageTag.indexOf("-")
  const baseLang = (dashIdx === -1 ? languageTag : languageTag.slice(0, dashIdx)).toLowerCase()
  const requiredScript = REQUIRED_SCRIPT_BY_BASE_LANG[baseLang]
  if (!requiredScript) return true
  return requiredScript.test(text)
}

/**
 * Local franc-based check for text that is already in the target language.
 *
 * Runs BEFORE any wrapper/spinner DOM insertion: detection is pure synchronous
 * CPU (`enableLLM: false` is deliberate), so same-language paragraphs can be
 * skipped without the insert-then-remove DOM churn and spinner flash they
 * previously paid. Texts under the length threshold are never skipped — franc
 * is unreliable on short input.
 */
export async function shouldSkipAsTargetLanguage(text: string, config: Config): Promise<boolean> {
  if (!config.pageTranslation.page.enableTargetLanguageSkip) return false
  const prepared = prepareTranslationText(text)
  if (prepared.length < MIN_LENGTH_FOR_TARGET_LANG_DETECTION) return false
  if (!couldTextBeLanguage(prepared, config.language.targetCode)) return false
  const detected = await detectLanguage(prepared, { enableLLM: false })
  // Regions do not count: franc reads European Portuguese as `pt-BR`, and a
  // `pt-PT` reader needs neither translated.
  return detected !== null && isSameLanguage(detected, config.language.targetCode)
}
