import type { LanguageTag } from "@read-frog/definitions"
import type { Config } from "@/types/config/config"
import { getDetectedCodeFromStorage, getFinalSourceCode } from "@/utils/config/languages"
import { getCurrentPageLanguage } from "@/utils/content/detected-page-language"
import { getDocumentSiteRule } from "@/utils/site-rules/effective"

const PURE_HANDLE_RE = /^@\S+$/u

const wordSegmenterCache = new Map<LanguageTag, Intl.Segmenter>()

function getWordSegmenter(sourceCode: LanguageTag): Intl.Segmenter {
  let segmenter = wordSegmenterCache.get(sourceCode)
  if (!segmenter) {
    segmenter = new Intl.Segmenter(sourceCode, { granularity: "word" })
    wordSegmenterCache.set(sourceCode, segmenter)
  }
  return segmenter
}

function hasFewerWordsThan(text: string, sourceCode: LanguageTag, minWords: number): boolean {
  const segmenter = getWordSegmenter(sourceCode)
  let count = 0
  for (const segment of segmenter.segment(text)) {
    if (segment.isWordLike && ++count >= minWords) {
      return false
    }
  }
  return true
}

async function getSourceCode(configSourceCode: LanguageTag | "auto"): Promise<LanguageTag> {
  if (configSourceCode !== "auto") return configSourceCode
  const localDetected = typeof window !== "undefined" ? getCurrentPageLanguage() : null
  if (localDetected) return localDetected
  const detectedCode = await getDetectedCodeFromStorage()
  return getFinalSourceCode(configSourceCode, detectedCode)
}

export async function shouldFilterSmallParagraph(text: string, config: Config): Promise<boolean> {
  if (PURE_HANDLE_RE.test(text.trim())) return true

  const siteRule = getDocumentSiteRule(config)
  const minCharactersPerNode =
    siteRule.minCharacters ?? config.pageTranslation.page.minCharactersPerNode
  const minWordsPerNode = siteRule.minWords ?? config.pageTranslation.page.minWordsPerNode
  const { sourceCode } = config.language

  if (minCharactersPerNode > 0 && text.length < minCharactersPerNode) return true

  if (minWordsPerNode > 0) {
    const finalSourceCode = await getSourceCode(sourceCode)
    if (hasFewerWordsThan(text, finalSourceCode, minWordsPerNode)) return true
  }

  return false
}
