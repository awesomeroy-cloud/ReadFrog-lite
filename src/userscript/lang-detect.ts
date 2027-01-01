import type { LanguageTag } from "@read-frog/definitions"

const URL_OR_EMAIL_RE = /^(?:https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+)$/i
const HAS_LETTER_RE = /\p{L}/u
const HAN_RE = /\p{Script=Han}/gu
const KANA_RE = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu
const HANGUL_RE = /\p{Script=Hangul}/gu
const LATIN_RE = /[A-Za-z]/g
const CYRILLIC_RE = /\p{Script=Cyrillic}/gu
const ARABIC_RE = /\p{Script=Arabic}/gu

function countMatches(text: string, re: RegExp): number {
  return text.match(re)?.length ?? 0
}

export function isTranslatableText(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length < 2) return false
  if (URL_OR_EMAIL_RE.test(trimmed)) return false
  return HAS_LETTER_RE.test(trimmed)
}

export function detectScriptLanguage(text: string): LanguageTag | null {
  const trimmed = text.trim()
  if (!trimmed) return null

  const han = countMatches(trimmed, HAN_RE)
  const kana = countMatches(trimmed, KANA_RE)
  const hangul = countMatches(trimmed, HANGUL_RE)
  const latin = countMatches(trimmed, LATIN_RE)
  const cyrillic = countMatches(trimmed, CYRILLIC_RE)
  const arabic = countMatches(trimmed, ARABIC_RE)
  const total = han + kana + hangul + latin + cyrillic + arabic
  if (total === 0) return null

  if (kana > 0 && (kana + han) / total >= 0.55) return "ja"
  if (hangul / total >= 0.5) return "ko"
  if (han / total >= 0.5) return "zh-Hans"
  if (cyrillic / total >= 0.55) return "ru"
  if (arabic / total >= 0.55) return "ar"
  if (latin / total >= 0.8) return "en"
  return null
}
