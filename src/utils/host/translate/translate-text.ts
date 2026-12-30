import type { LanguageTag, LangLevel } from "@read-frog/definitions"
import type { LLMProviderConfig, TranslateProviderConfig } from "@read-frog/providers"
import type { ParagraphDiagnosis } from "./paragraph-diagnosis"
import type { Config } from "@/types/config/config"
import type { TranslationTextFormat } from "@/types/config/translate"
import type { WebPagePromptContext } from "@/types/content"
import type { MatchedTerm } from "@/utils/glossary/types"
import type { PromptableProviderRef, SerializableProviderRef } from "@/utils/providers/provider-ref"
import type { ResolvedProviderRef } from "@/utils/providers/provider-registry"
import { isSameLanguage, LANGUAGE_ENGLISH_NAMES } from "@read-frog/definitions"
import { isAPIProviderConfig, isLLMProviderConfig } from "@read-frog/providers"
import { toastManager } from "@/components/ui/base-ui/toast"
import { isNoTranslationSentinel } from "@/utils/constants/prompt"
import { detectLanguage } from "@/utils/content/language"
import { resolveGlossaryTerms } from "@/utils/glossary/active-matcher"
import { i18n } from "@/utils/i18n"
import { createLogger } from "@/utils/logging/logger"
import { getTranslatePrompt } from "@/utils/prompts/translate"
import { getProviderCacheIdentity, serializeProviderRef } from "@/utils/providers/provider-ref"
import {
  isUsableProviderRef,
  resolveProviderRefForCapability,
} from "@/utils/providers/provider-registry"
import { TranslationCancelledError } from "@/utils/request/cancellation"
import { Sha256Hex } from "../../hash"
import { sendMessage } from "../../message"
import { getInMemoryTranslation, storeInMemoryTranslation } from "./in-memory-translation-cache"
import { prepareTranslationText } from "./text-preparation"
import { getPageTranslationSessionId } from "./translation-session"

const log = createLogger("host/translate/translate-text")

export const MIN_LENGTH_FOR_SKIP_LANGUAGE_DETECTION = 10

export async function shouldSkipByLanguage(
  text: string,
  skipLanguages: LanguageTag[],
): Promise<boolean> {
  const detectedLang = await detectLanguage(text, {
    minLength: MIN_LENGTH_FOR_SKIP_LANGUAGE_DETECTION,
    enableLLM: false,
  })
  if (!detectedLang) return false
  return skipLanguages.some((language) => isSameLanguage(language, detectedLang))
}

export function normalizePromptContextValue(
  value: string | null | undefined,
): string | null | undefined {
  if (value === null || value === undefined) return value
  return value.trim() === "" ? null : value
}

function normalizeWebPagePromptContext(
  webPageContext?: WebPagePromptContext,
): WebPagePromptContext | undefined {
  if (!webPageContext) return undefined
  return {
    webTitle: normalizePromptContextValue(webPageContext.webTitle),
    webDescription: normalizePromptContextValue(webPageContext.webDescription),
    webContent: normalizePromptContextValue(webPageContext.webContent),
    webSummary: normalizePromptContextValue(webPageContext.webSummary),
  }
}

async function buildWebPageHashComponents(
  text: string,
  providerRef: SerializableProviderRef,
  partialLangConfig: { sourceCode: LanguageTag | "auto"; targetCode: LanguageTag },
  enableAIContentAware: boolean,
  textFormat: TranslationTextFormat,
  preserveLineBreaks: boolean,
  glossaryTerms: readonly MatchedTerm[],
  webPageContext?: WebPagePromptContext,
): Promise<string[]> {
  const preparedText = prepareTranslationText(text)
  const normalizedWebPageContext = normalizeWebPagePromptContext(webPageContext)
  const providerConfig = providerRef.config
  const hashComponents = [
    preparedText,
    getProviderCacheIdentity(providerRef),
    partialLangConfig.sourceCode,
    partialLangConfig.targetCode,
  ]

  if (!isLLMProviderConfig(providerConfig)) {
    hashComponents.push(`textFormat:${textFormat}`)
    if (preserveLineBreaks && providerConfig.provider === "google-translate") {
      hashComponents.push("preserveLineBreaks:true")
    }
    return hashComponents
  }

  const targetLangName = LANGUAGE_ENGLISH_NAMES[partialLangConfig.targetCode]
  const { systemPrompt, prompt } = await getTranslatePrompt(targetLangName, preparedText, {
    isBatch: true,
    context: normalizedWebPageContext,
    glossaryTerms,
  })
  hashComponents.push(systemPrompt, prompt)
  hashComponents.push(
    enableAIContentAware ? "enableAIContentAware=true" : "enableAIContentAware=false",
  )

  if (enableAIContentAware && normalizedWebPageContext) {
    if (normalizedWebPageContext.webTitle) {
      hashComponents.push(`webTitle:${normalizedWebPageContext.webTitle}`)
    }
    if (normalizedWebPageContext.webDescription) {
      hashComponents.push(`webDescription:${normalizedWebPageContext.webDescription}`)
    }
    if (normalizedWebPageContext.webContent) {
      hashComponents.push(`webContent:${normalizedWebPageContext.webContent.slice(0, 1000)}`)
    }
    if (normalizedWebPageContext.webSummary) {
      hashComponents.push(`webSummary:${normalizedWebPageContext.webSummary}`)
    }
  }

  return hashComponents
}

export function resolvePageProviderRef(
  provider: ResolvedProviderRef<LLMProviderConfig>,
): Promise<PromptableProviderRef>
export function resolvePageProviderRef(
  provider: ResolvedProviderRef<TranslateProviderConfig>,
): Promise<SerializableProviderRef>
export async function resolvePageProviderRef(
  provider: ResolvedProviderRef<TranslateProviderConfig>,
): Promise<SerializableProviderRef> {
  return serializeProviderRef(provider)
}

export interface TranslateTextOptions {
  text: string
  langConfig: {
    sourceCode: LanguageTag | "auto"
    targetCode: LanguageTag
    level: LangLevel
  }
  providerConfig: ResolvedProviderRef<TranslateProviderConfig>
  enableAIContentAware?: boolean
  extraHashTags?: string[]
  webPageContext?: WebPagePromptContext
  textFormat?: TranslationTextFormat
  preserveLineBreaks?: boolean
  sessionId?: string
  forceRetranslation?: boolean
  glossaryEnabled?: boolean
  diagnosis?: ParagraphDiagnosis
}

export async function translateTextCore(options: TranslateTextOptions): Promise<string> {
  const {
    text,
    langConfig,
    providerConfig,
    enableAIContentAware = false,
    extraHashTags = [],
    webPageContext,
    textFormat = "plain",
    preserveLineBreaks = false,
    sessionId,
    forceRetranslation = false,
    glossaryEnabled = false,
    diagnosis,
  } = options

  const preparedText = prepareTranslationText(text)
  if (preparedText === "") {
    diagnosis?.untranslated("noProse")
    return ""
  }

  if (sessionId !== undefined && getPageTranslationSessionId() !== sessionId) {
    throw new TranslationCancelledError(sessionId)
  }

  const normalizedWebPageContext = normalizeWebPagePromptContext(webPageContext)
  const providerRef = await resolvePageProviderRef(providerConfig)

  const { terms: glossaryTerms, revision: glossaryRevision } = await resolveGlossaryTerms(
    preparedText,
    glossaryEnabled,
    langConfig.targetCode,
  )

  const hashComponents = await buildWebPageHashComponents(
    preparedText,
    providerRef,
    { sourceCode: langConfig.sourceCode, targetCode: langConfig.targetCode },
    enableAIContentAware,
    textFormat,
    preserveLineBreaks,
    glossaryTerms,
    normalizedWebPageContext,
  )
  hashComponents.push(...extraHashTags)

  if (sessionId !== undefined && getPageTranslationSessionId() !== sessionId) {
    throw new TranslationCancelledError(sessionId)
  }

  const hash = Sha256Hex(...hashComponents)
  if (sessionId !== undefined && !forceRetranslation) {
    const memoryHit = getInMemoryTranslation(hash)
    if (memoryHit !== undefined) {
      return toDisplayedResult(memoryHit, diagnosis)
    }
  }

  const result = await sendMessage("enqueueTranslateRequest", {
    text: preparedText,
    langConfig,
    providerRef,
    scheduleAt: Date.now(),
    hash,
    textFormat,
    preserveLineBreaks,
    webTitle: normalizedWebPageContext?.webTitle,
    webDescription: normalizedWebPageContext?.webDescription,
    webContent: normalizedWebPageContext?.webContent,
    webSummary: normalizedWebPageContext?.webSummary,
    sessionId,
    forceRetranslation,
    glossaryTerms,
    glossaryRevision,
  })
  if (sessionId !== undefined) {
    storeInMemoryTranslation(hash, result)
  }
  return toDisplayedResult(result, diagnosis)
}

function toDisplayedResult(result: string, diagnosis: ParagraphDiagnosis | undefined): string {
  if (isNoTranslationSentinel(result)) {
    diagnosis?.untranslated("noTranslationNeeded")
    return ""
  }
  if (!result.trim()) diagnosis?.untranslated("emptyResult")
  return result
}

export function providerNeedsReselectTitle(provider: ResolvedProviderRef | null | undefined) {
  return i18n.t(
    provider
      ? "options.selectionToolbar.errors.providerDisabled"
      : "options.selectionToolbar.errors.providerUnavailable",
  )
}

export function toastProviderNeedsReselect(provider: ResolvedProviderRef | null | undefined) {
  toastManager.add({
    id: "provider-needs-reselect",
    type: "error",
    title: providerNeedsReselectTitle(provider),
    description: i18n.t("configReference.reselectProvider"),
  })
}

export function validateTranslationConfigAndToast(
  config: Pick<Config, "providersConfig" | "pageTranslation" | "language">,
): boolean {
  const { providersConfig, pageTranslation: translateConfig, language: languageConfig } = config
  const provider = resolveProviderRefForCapability(
    "pageTranslation",
    providersConfig,
    translateConfig.providerId,
  )
  if (!isUsableProviderRef(provider)) {
    toastProviderNeedsReselect(provider)
    log.info("Page translation not started: the provider is missing or turned off")
    return false
  }

  if (
    languageConfig.sourceCode !== "auto" &&
    isSameLanguage(languageConfig.sourceCode, languageConfig.targetCode)
  ) {
    toastManager.add({ type: "error", title: i18n.t("translation.sameLanguage") })
    log.info("Page translation not started: source and target language are the same")
    return false
  }

  if (
    isAPIProviderConfig(provider.config) &&
    !provider.config.apiKey?.trim() &&
    !["deeplx", "ollama"].includes(provider.config.provider)
  ) {
    toastManager.add({ type: "error", title: i18n.t("noAPIKeyConfig.warning") })
    log.info("Page translation not started: the provider has no API key")
    return false
  }

  return true
}
