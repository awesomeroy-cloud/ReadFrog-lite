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
  if (!HAS_LETTER_RE.test(trimmed)) return false
  return true
}

export function isAlreadyTargetLanguage(text: string, targetLang: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return true

  const lang = targetLang.trim().toLowerCase().split("-")[0] ?? ""
  const han = countMatches(trimmed, HAN_RE)
  const kana = countMatches(trimmed, KANA_RE)
  const hangul = countMatches(trimmed, HANGUL_RE)
  const latin = countMatches(trimmed, LATIN_RE)
  const cyrillic = countMatches(trimmed, CYRILLIC_RE)
  const arabic = countMatches(trimmed, ARABIC_RE)
  const total = han + kana + hangul + latin + cyrillic + arabic
  if (total === 0) return true

  if (lang === "zh") {
    return han / total >= 0.55 && kana === 0
  }
  if (lang === "ja") {
    return (kana + han) / total >= 0.65 && kana > 0
  }
  if (lang === "ko") {
    return hangul / total >= 0.55
  }
  if (lang === "en") {
    return latin / total >= 0.85
  }
  if (lang === "ru") {
    return cyrillic / total >= 0.6
  }
  if (lang === "ar") {
    return arabic / total >= 0.6
  }
  return false
}
