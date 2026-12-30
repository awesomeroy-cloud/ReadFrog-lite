import { LANGUAGE_TAGS, resolveLanguage } from "@read-frog/definitions"
import { describe, expect, it } from "vitest"
import { SUPPORTED_UI_LOCALES } from "@/utils/i18n/locales"
import {
  contentLocaleFor,
  getImproveWritingLabels,
  getSentenceAnalysisLabels,
  langCodeOfLocale,
} from "../labels"

const SA_PREFIX = "options.selectionToolbar.customActions.templates.sentenceAnalysis"

describe("contentLocaleFor", () => {
  it.each(SUPPORTED_UI_LOCALES)("gives a reader of %s's language its words", (locale) => {
    expect(contentLocaleFor(langCodeOfLocale(locale))).toBe(locale)
  })

  it("names each UI locale's language as the definitions do", () => {
    for (const locale of SUPPORTED_UI_LOCALES) {
      const code = langCodeOfLocale(locale)
      expect(LANGUAGE_TAGS).toContain(code)
      expect(code).toBe(resolveLanguage(locale))
    }
  })

  it("falls back to the UI language for a target language it has no words in", () => {
    // The i18n mock's UI language is en.
    expect(contentLocaleFor("fr")).toBe("en")
    expect(contentLocaleFor("yue")).toBe("en")
  })
})

describe("getSentenceAnalysisLabels", () => {
  // The i18n mock tags each key with the locale it was asked in.
  it("names every value in the locale asked for", () => {
    const labels = getSentenceAnalysisLabels("zh-CN")
    expect(labels.roles.subject).toBe(`${SA_PREFIX}.roles.subject@zh-CN`)
    expect(labels.clauses.attributive).toBe(`${SA_PREFIX}.clauses.attributive@zh-CN`)
    expect(labels.forms["present-participle"]).toBe(`${SA_PREFIX}.forms.presentParticiple@zh-CN`)
    expect(labels.obstacles["dummy-it"]).toBe(`${SA_PREFIX}.obstacles.dummyIt@zh-CN`)
    expect(labels.trunk).toBe(`${SA_PREFIX}.trunkLabel@zh-CN`)
  })

  it("builds a locale's words once", () => {
    expect(getSentenceAnalysisLabels("en")).toBe(getSentenceAnalysisLabels("en"))
    expect(getSentenceAnalysisLabels("en")).not.toBe(getSentenceAnalysisLabels("zh-CN"))
  })
})

describe("getImproveWritingLabels", () => {
  const IW_PREFIX = "options.selectionToolbar.customActions.templates.improveWriting"

  it("names every value in the locale asked for", () => {
    const labels = getImproveWritingLabels("zh-CN")
    expect(labels.types["word-choice"]).toBe(`${IW_PREFIX}.types.wordChoice@zh-CN`)
    expect(labels.types.good).toBe(`${IW_PREFIX}.types.good@zh-CN`)
    expect(labels.tiers.awkward).toBe(`${IW_PREFIX}.tiers.awkward@zh-CN`)
    expect(labels.hideFixes).toBe(`${IW_PREFIX}.hideFixesLabel@zh-CN`)
    expect(labels.remove).toBe(`${IW_PREFIX}.removeLabel@zh-CN`)
  })

  it("builds a locale's words once", () => {
    expect(getImproveWritingLabels("en")).toBe(getImproveWritingLabels("en"))
    expect(getImproveWritingLabels("en")).not.toBe(getImproveWritingLabels("zh-CN"))
  })
})
