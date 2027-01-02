import type { LanguageTag } from "@read-frog/definitions"
import type { TranslateProviderConfig } from "@read-frog/providers"
import type { ParagraphDiagnosis } from "./paragraph-diagnosis"
import type { Config, InputTranslationLang } from "@/types/config/config"
import type { TranslationTextFormat } from "@/types/config/translate"
import type { ResolvedProviderRef } from "@/utils/providers/provider-registry"
import { getDetectedCodeFromStorage, getFinalSourceCode } from "@/utils/config/languages"
import {
  BUILT_IN_PAGE_TRANSLATE_PROMPTS,
  DEFAULT_TRANSLATE_PROMPT_ID,
  getTokenCellText,
  WEB_CONTENT,
  WEB_DESCRIPTION,
} from "@/utils/constants/prompt"
import { getSourceDocumentTitle } from "@/utils/content/document-title"
import { getDocumentDescription } from "@/utils/content/metadata"
import { createLogger } from "@/utils/logging/logger"
import {
  canResolvedProviderRefGenerateText,
  resolvePageTranslationProvider,
} from "@/utils/providers/provider-ref"
import {
  isUsableProviderRef,
  resolveProviderRefForCapability,
} from "@/utils/providers/provider-registry"
import { getLocalConfig } from "../../config/storage"
import { shouldSkipAsTargetLanguage } from "./target-language-skip"
import { prepareTranslationText } from "./text-preparation"
import {
  MIN_LENGTH_FOR_SKIP_LANGUAGE_DETECTION,
  resolvePageProviderRef,
  shouldSkipByLanguage,
  translateTextCore,
} from "./translate-text"
import { getPageTranslationSessionId } from "./translation-session"
import { getOrCreateWebPageContext } from "./webpage-context"
import { getOrGenerateWebPageSummary } from "./webpage-summary"

const log = createLogger("host/translate/translate-variants")

async function getConfigOrThrow(): Promise<Config> {
  const config = await getLocalConfig()
  if (!config) {
    throw new Error("No global config when translate text")
  }
  return config
}

function getActivePagePromptContextNeeds(
  translateConfig: Pick<Config["pageTranslation"], "customPromptsConfig">,
): { needsContent: boolean; needsDescription: boolean } {
  const { patterns, promptId } = translateConfig.customPromptsConfig
  const resolvedPromptId = promptId || DEFAULT_TRANSLATE_PROMPT_ID
  const builtInPrompt = Object.hasOwn(BUILT_IN_PAGE_TRANSLATE_PROMPTS, resolvedPromptId)
    ? BUILT_IN_PAGE_TRANSLATE_PROMPTS[
        resolvedPromptId as keyof typeof BUILT_IN_PAGE_TRANSLATE_PROMPTS
      ]
    : undefined
  const customPrompt = patterns.find((pattern) => pattern.id === resolvedPromptId)
  const selected =
    builtInPrompt ?? customPrompt ?? BUILT_IN_PAGE_TRANSLATE_PROMPTS[DEFAULT_TRANSLATE_PROMPT_ID]

  const contentToken = getTokenCellText(WEB_CONTENT)
  const descriptionToken = getTokenCellText(WEB_DESCRIPTION)
  return {
    needsContent:
      selected.systemPrompt.includes(contentToken) || selected.prompt.includes(contentToken),
    needsDescription:
      selected.systemPrompt.includes(descriptionToken) ||
      selected.prompt.includes(descriptionToken),
  }
}

async function getWebPagePromptContext(
  providerConfig: ResolvedProviderRef<TranslateProviderConfig>,
  config: Config,
  includeSummary: boolean,
): Promise<
  | { webTitle: string; webDescription?: string; webContent?: string; webSummary?: string }
  | undefined
> {
  if (!canResolvedProviderRefGenerateText(providerConfig)) {
    return undefined
  }

  const enableAIContentAware = config.pageTranslation.enableAIContentAware
  const { needsContent, needsDescription } = getActivePagePromptContextNeeds(config.pageTranslation)

  // Fast path: when Smart Context is off and the active prompt does not use
  // {{webContent}}, skip loading/running Defuddle on the full page DOM.
  if (!enableAIContentAware && !needsContent) {
    if (typeof document === "undefined") return undefined
    return {
      webTitle: getSourceDocumentTitle(),
      webDescription: needsDescription ? getDocumentDescription(document) : undefined,
      webContent: undefined,
      webSummary: undefined,
    }
  }

  const webPageContext = await getOrCreateWebPageContext()
  if (!webPageContext) {
    return undefined
  }

  let webSummary: string | null | undefined
  if (includeSummary && enableAIContentAware) {
    webSummary = await getOrGenerateWebPageSummary(
      webPageContext,
      await resolvePageProviderRef(providerConfig),
      enableAIContentAware,
    )
  }

  return {
    webTitle: webPageContext.webTitle,
    webDescription: webPageContext.webDescription,
    webContent: webPageContext.webContent,
    webSummary: webSummary ?? undefined,
  }
}

async function translateTextUsingPageConfig(
  config: Config,
  text: string,
  options: {
    extraHashTags?: string[]
    webPageContext?: {
      webTitle?: string | null
      webDescription?: string | null
      webContent?: string | null
      webSummary?: string | null
    }
    textFormat?: TranslationTextFormat
    preserveLineBreaks?: boolean
    // Session captured at pipeline entry by the caller; see translateTextForPage.
    sessionId?: string
    forceRetranslation?: boolean
    diagnosis?: ParagraphDiagnosis
  } = {},
): Promise<string> {
  const { diagnosis } = options
  const preparedText = prepareTranslationText(text)
  if (preparedText === "") {
    diagnosis?.untranslated("noProse")
    return ""
  }

  const providerConfig = resolvePageTranslationProvider(config)

  // Backstop only: the page modes hoist this check before DOM insertion, but
  // other callers (e.g. the page title) still rely on it here. Cached via the
  // Unicode script fast-path & franc LRU so the repeat check is O(1).
  if (await shouldSkipAsTargetLanguage(preparedText, config)) {
    log.debug("Skipped: already in the target language", { text: preparedText })
    diagnosis?.untranslated("targetLanguage")
    return ""
  }

  // Skip translation if text is in skipLanguages list (page translation only)
  const { skipLanguages } = config.pageTranslation.page
  if (skipLanguages.length > 0 && preparedText.length >= MIN_LENGTH_FOR_SKIP_LANGUAGE_DETECTION) {
    const shouldSkip = await shouldSkipByLanguage(preparedText, skipLanguages)
    if (shouldSkip) {
      log.debug("Skipped: in a language set to skip", { text: preparedText })
      diagnosis?.untranslated("skipLanguage")
      return ""
    }
  }

  return translateTextCore({
    text: preparedText,
    langConfig: config.language,
    providerConfig,
    enableAIContentAware: config.pageTranslation.enableAIContentAware,
    glossaryEnabled: config.glossary.enabled,
    extraHashTags: options.extraHashTags,
    webPageContext: options.webPageContext,
    textFormat: options.textFormat,
    preserveLineBreaks: options.preserveLineBreaks,
    sessionId: options.sessionId,
    forceRetranslation: options.forceRetranslation,
    diagnosis,
  })
}

export interface PageTranslationRequestOptions {
  preserveLineBreaks?: boolean
  forceRetranslation?: boolean
  /** Told why the answer is empty, by whichever step made it so. */
  diagnosis?: ParagraphDiagnosis
}

/**
 * Page translation — uses FEATURE_PROVIDER_DEFS['translate'].
 * Includes skip-language logic (page translation only).
 */
export async function translateTextForPage(
  text: string,
  textFormat: TranslationTextFormat = "plain",
  options?: PageTranslationRequestOptions,
): Promise<string> {
  // Capture the session id synchronously at pipeline entry. Reading it later
  // (after the awaits below, e.g. the network-backed page summary) could see
  // null if the user cancelled mid-request — the request would then be sent
  // unscoped and stay permanently uncancellable, re-creating #1881.
  const sessionId = getPageTranslationSessionId() ?? undefined
  const config = await getConfigOrThrow()
  const providerConfig = resolvePageTranslationProvider(config)
  const webPageContext = await getWebPagePromptContext(providerConfig, config, true)

  return translateTextUsingPageConfig(config, text, {
    webPageContext,
    textFormat,
    preserveLineBreaks: options?.preserveLineBreaks,
    sessionId,
    forceRetranslation: options?.forceRetranslation,
    diagnosis: options?.diagnosis,
  })
}

/**
 * Page title translation — uses page translation settings, but always treats the
 * current source title as the webpage title context.
 */
export async function translateTextForPageTitle(text: string): Promise<string> {
  const sessionId = getPageTranslationSessionId() ?? undefined
  const config = await getConfigOrThrow()
  const providerConfig = resolvePageTranslationProvider(config)
  const webPageContext = config.pageTranslation.enableAIContentAware
    ? await getWebPagePromptContext(providerConfig, config, false)
    : undefined

  return translateTextUsingPageConfig(config, text, {
    extraHashTags: ["pageTitleTranslation"],
    webPageContext: {
      webTitle: text,
      webDescription: webPageContext?.webDescription,
      webContent: webPageContext?.webContent,
      webSummary: webPageContext?.webSummary,
    },
    sessionId,
  })
}

async function resolveInputLang(
  lang: InputTranslationLang,
  globalLangConfig: Config["language"],
): Promise<LanguageTag> {
  if (lang === "sourceCode") {
    const detectedCode = await getDetectedCodeFromStorage()
    return getFinalSourceCode(globalLangConfig.sourceCode, detectedCode)
  }
  if (lang === "targetCode") {
    return globalLangConfig.targetCode
  }
  return lang
}

/**
 * Input translation — uses FEATURE_PROVIDER_DEFS['inputTranslation'].
 */
export async function translateTextForInput(
  text: string,
  fromLang: InputTranslationLang,
  toLang: InputTranslationLang,
  onTargetLanguageResolved?: (targetLanguage: LanguageTag) => void,
): Promise<string> {
  const config = await getConfigOrThrow()
  // Capability-based, not resolveProviderConfig: that helper looks the id up in
  // providersConfig and throws for a built-in provider, which is never a row
  // there.
  const resolved = resolveProviderRefForCapability(
    "inputTranslation",
    config.providersConfig,
    config.inputTranslation.providerId,
  )
  if (!isUsableProviderRef(resolved)) {
    throw new Error(`No input translation provider for id "${config.inputTranslation.providerId}"`)
  }

  const resolvedFromLang = await resolveInputLang(fromLang, config.language)
  const resolvedToLang = await resolveInputLang(toLang, config.language)
  onTargetLanguageResolved?.(resolvedToLang)

  if (resolvedFromLang === resolvedToLang) {
    return ""
  }

  const webPageContext = await getWebPagePromptContext(resolved, config, true)

  return translateTextCore({
    text,
    langConfig: {
      sourceCode: resolvedFromLang,
      targetCode: resolvedToLang,
      level: config.language.level,
    },
    extraHashTags: [`inputTranslation:${fromLang}->${toLang}`],
    providerConfig: resolved,
    enableAIContentAware: config.pageTranslation.enableAIContentAware,
    glossaryEnabled: config.glossary.enabled,
    webPageContext,
    // User-typed newlines are always meaningful.
    preserveLineBreaks: true,
  })
}
