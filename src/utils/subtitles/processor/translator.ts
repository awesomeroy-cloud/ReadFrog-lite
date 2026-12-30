import type { SubtitlesFragment } from "../types"
import type { Config } from "@/types/config/config"
import type { BatchQueueConfig } from "@/types/config/translate"
import type { SubtitlePromptContext } from "@/types/content"
import type { MatchedTerm } from "@/utils/glossary/types"
import type { PromptableProviderRef, SerializableProviderRef } from "@/utils/providers/provider-ref"
import type { ResolvedProviderRef } from "@/utils/providers/provider-registry"
import { LANGUAGE_ENGLISH_NAMES } from "@read-frog/definitions"
import { DEFAULT_PROVIDER_CONFIG, isLLMProviderConfig } from "@read-frog/providers"
import { getLocalConfig } from "@/utils/config/storage"
import { TRANSLATION_BATCH_SIZE } from "@/utils/constants/subtitles"
import { cleanText } from "@/utils/content/utils"
import { resolveGlossaryTerms } from "@/utils/glossary/active-matcher"
import { Sha256Hex } from "@/utils/hash"
import { prepareTranslationText } from "@/utils/host/translate/text-preparation"
import {
  normalizePromptContextValue,
  providerNeedsReselectTitle,
  toastProviderNeedsReselect,
} from "@/utils/host/translate/translate-text"
import { i18n } from "@/utils/i18n"
import { createLogger } from "@/utils/logging/logger"
import { sendMessage } from "@/utils/message"
import { getSubtitlesTranslatePrompt } from "@/utils/prompts/subtitles"
import {
  canResolvedProviderRefGenerateText,
  getProviderCacheIdentity,
  serializeProviderRef,
} from "@/utils/providers/provider-ref"
import {
  isUsableProviderRef,
  resolveProviderRefForCapability,
} from "@/utils/providers/provider-registry"
import { getRequestErrorMetaChain } from "@/utils/request/retry-policy"

const log = createLogger("subtitles/processor/translator")

export type SubtitlesTask = "lineTranslation" | "summary" | "segmentation"

function getProviderStatusMessage(error: unknown): string | undefined {
  const chain = getRequestErrorMetaChain(error)
  switch (chain.find(({ statusCode }) => statusCode !== undefined)?.statusCode) {
    case 429:
      return i18n.t("subtitles.errors.aiRateLimited")
    case 401:
    case 403:
      return i18n.t("subtitles.errors.aiAuthFailed")
    case 500:
    case 502:
    case 503:
      return i18n.t("subtitles.errors.aiServiceUnavailable")
    default:
      return undefined
  }
}

function toFriendlyErrorMessage(error: unknown): string {
  const statusMessage = getProviderStatusMessage(error)
  if (statusMessage) return statusMessage
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes("No Response") || message.includes("Empty response")) {
    return i18n.t("subtitles.errors.aiNoResponse")
  }
  return message
}

function withProviderName(message: string, providerRef: SerializableProviderRef): string {
  return `${providerRef.config.name}: ${message}`
}

export interface SubtitlesVideoContext {
  videoTitle: string
  videoDescription?: string | null
  subtitlesTextContent: string
  summary?: string | null
  aiSegmentation?: boolean
}

function getSubtitlesTranscriptIdentity(subtitlesTextContent: string): string | undefined {
  const preparedText = cleanText(subtitlesTextContent)
  return preparedText ? Sha256Hex(preparedText) : undefined
}

export function buildSubtitlesSummaryContextHash(
  videoContext: Pick<SubtitlesVideoContext, "subtitlesTextContent">,
  providerRef?: SerializableProviderRef,
): string | undefined {
  const transcriptIdentity = getSubtitlesTranscriptIdentity(videoContext.subtitlesTextContent)
  if (!transcriptIdentity) return undefined
  return Sha256Hex(transcriptIdentity, providerRef ? getProviderCacheIdentity(providerRef) : "")
}

function normalizeSubtitlePromptContext(
  videoContext: SubtitlesVideoContext,
): SubtitlePromptContext {
  return {
    webTitle: normalizePromptContextValue(videoContext.videoTitle),
    webDescription: normalizePromptContextValue(videoContext.videoDescription),
    videoSummary: normalizePromptContextValue(videoContext.summary),
  }
}

async function buildSubtitleHashComponents(
  text: string,
  providerRef: SerializableProviderRef,
  partialLangConfig: {
    sourceCode: Config["language"]["sourceCode"]
    targetCode: Config["language"]["targetCode"]
  },
  enableAIContentAware: boolean,
  {
    subtitlesTextContent,
    aiSegmentation,
  }: Pick<SubtitlesVideoContext, "subtitlesTextContent" | "aiSegmentation">,
  glossaryTerms: readonly MatchedTerm[],
): Promise<string[]> {
  const preparedText = prepareTranslationText(text)
  const hashComponents = [
    preparedText,
    getProviderCacheIdentity(providerRef),
    partialLangConfig.sourceCode,
    partialLangConfig.targetCode,
  ]

  if (!isLLMProviderConfig(providerRef.config)) {
    return hashComponents
  }

  const targetLangName = LANGUAGE_ENGLISH_NAMES[partialLangConfig.targetCode]
  const { systemPrompt, prompt } = await getSubtitlesTranslatePrompt(targetLangName, preparedText, {
    isBatch: true,
    context: {},
    glossaryTerms,
  })
  hashComponents.push(systemPrompt, prompt)
  hashComponents.push(
    enableAIContentAware ? "enableAIContentAware=true" : "enableAIContentAware=false",
  )

  const transcriptIdentity = getSubtitlesTranscriptIdentity(subtitlesTextContent)
  if (transcriptIdentity) {
    hashComponents.push(`transcript:${transcriptIdentity}`)
  }
  if (aiSegmentation) {
    hashComponents.push("aiSegmentation=true")
  }
  return hashComponents
}

async function translateSingleSubtitle(
  text: string,
  langConfig: Config["language"],
  providerRef: SerializableProviderRef,
  enableAIContentAware: boolean,
  glossaryEnabled: boolean,
  videoContext: SubtitlesVideoContext,
): Promise<string> {
  const subtitlePromptContext = normalizeSubtitlePromptContext(videoContext)
  const { terms: glossaryTerms, revision: glossaryRevision } = await resolveGlossaryTerms(
    prepareTranslationText(text),
    glossaryEnabled,
    langConfig.targetCode,
  )
  const hashComponents = await buildSubtitleHashComponents(
    text,
    providerRef,
    { sourceCode: langConfig.sourceCode, targetCode: langConfig.targetCode },
    enableAIContentAware,
    videoContext,
    glossaryTerms,
  )

  return await sendMessage("enqueueSubtitlesTranslateRequest", {
    text,
    langConfig,
    providerRef,
    scheduleAt: Date.now(),
    hash: Sha256Hex(...hashComponents),
    webTitle: subtitlePromptContext.webTitle,
    webDescription: subtitlePromptContext.webDescription,
    summary: enableAIContentAware ? subtitlePromptContext.videoSummary : undefined,
    glossaryTerms,
    glossaryRevision,
  })
}

export type SubtitlesProviderResolution<
  Ref extends SerializableProviderRef = SerializableProviderRef,
> =
  | { status: "ok"; ref: Ref }
  | { status: "notPromptable" }
  | { status: "unusable"; provider: ResolvedProviderRef | null }
  | { status: "none" }

export class SubtitlesProviderNeedsReselectError extends Error {
  override name = "SubtitlesProviderNeedsReselectError"
}

export function resolveSubtitlesProvider(
  config: Config,
  task: "lineTranslation",
): Promise<SubtitlesProviderResolution>
export function resolveSubtitlesProvider(
  config: Config,
  task: "summary" | "segmentation",
): Promise<SubtitlesProviderResolution<PromptableProviderRef>>
export function resolveSubtitlesProvider(
  config: Config,
  task: SubtitlesTask,
): Promise<SubtitlesProviderResolution>
export async function resolveSubtitlesProvider(
  config: Config,
  task: SubtitlesTask,
): Promise<SubtitlesProviderResolution> {
  const resolved = resolveProviderRefForCapability(
    "videoSubtitles",
    config.providersConfig,
    config.videoSubtitles.providerId,
  )
  if (!isUsableProviderRef(resolved)) {
    return { status: "unusable", provider: resolved }
  }
  try {
    if (task !== "lineTranslation" && !canResolvedProviderRefGenerateText(resolved)) {
      return { status: "notPromptable" }
    }
    return { status: "ok", ref: await serializeProviderRef(resolved) }
  } catch (error) {
    log.warn("Provider ref resolution failed", { error })
    return { status: "none" }
  }
}

export function resolveSubtitlesProviderRef(
  config: Config,
  task: "lineTranslation",
): Promise<SerializableProviderRef | null>
export function resolveSubtitlesProviderRef(
  config: Config,
  task: "summary" | "segmentation",
): Promise<PromptableProviderRef | null>
export async function resolveSubtitlesProviderRef(
  config: Config,
  task: SubtitlesTask,
): Promise<SerializableProviderRef | null> {
  const resolution = await resolveSubtitlesProvider(config, task)
  return resolution.status === "ok" ? resolution.ref : null
}

export function isSubtitlesProviderAi(config: Config): boolean {
  const resolved = resolveProviderRefForCapability(
    "videoSubtitles",
    config.providersConfig,
    config.videoSubtitles.providerId,
  )
  return isUsableProviderRef(resolved) && canResolvedProviderRefGenerateText(resolved)
}

export function shouldUseMachinePlaceholder(config: Config): boolean {
  return (
    isSubtitlesProviderAi(config) &&
    config.providersConfig.some(
      (provider) => provider.provider === "microsoft-translate" && provider.enabled,
    )
  )
}

export function getSubtitlesPassLimits(config: Config): BatchQueueConfig {
  if (isSubtitlesProviderAi(config)) {
    return config.videoSubtitles.batchQueueConfig
  }
  return {
    maxItemsPerBatch: TRANSLATION_BATCH_SIZE,
    maxCharactersPerBatch: Number.POSITIVE_INFINITY,
  }
}

const MACHINE_PLACEHOLDER_PROVIDER_REF: SerializableProviderRef = {
  kind: "local",
  config: DEFAULT_PROVIDER_CONFIG["microsoft-translate"],
}

export async function translateSubtitleWithMachine(text: string): Promise<string> {
  const config = await getLocalConfig()
  if (!config) return ""
  const langConfig = config.language
  const hashComponents = await buildSubtitleHashComponents(
    text,
    MACHINE_PLACEHOLDER_PROVIDER_REF,
    { sourceCode: langConfig.sourceCode, targetCode: langConfig.targetCode },
    false,
    { subtitlesTextContent: "" },
    [],
  )
  return await sendMessage("translateSubtitleWithMachine", {
    text,
    langConfig,
    hash: Sha256Hex(...hashComponents),
  })
}

export async function fetchSubtitlesSummary(
  videoContext: SubtitlesVideoContext,
  configOverride?: Config,
  providerRef?: PromptableProviderRef | null,
): Promise<string | null> {
  if (providerRef === null) return null
  const config = configOverride ?? (await getLocalConfig())
  if (!config?.pageTranslation.enableAIContentAware) return null
  const ref = providerRef ?? (await resolveSubtitlesProviderRef(config, "summary"))
  if (!ref || !videoContext.videoTitle || !videoContext.subtitlesTextContent) return null
  return await sendMessage("getSubtitlesSummary", {
    videoTitle: videoContext.videoTitle,
    subtitlesContext: videoContext.subtitlesTextContent,
    providerRef: ref,
  })
}

export async function translateSubtitles(
  fragments: SubtitlesFragment[],
  videoContext: SubtitlesVideoContext,
  configOverride?: Config,
  onLinesFailed?: (lines: SubtitlesFragment[], error: Error) => void,
): Promise<SubtitlesFragment[]> {
  const config = configOverride ?? (await getLocalConfig())
  if (!config) {
    return fragments.map((f) => ({ ...f, translation: "" }))
  }

  const resolution = await resolveSubtitlesProvider(config, "lineTranslation")
  if (resolution.status === "unusable") {
    toastProviderNeedsReselect(resolution.provider)
    throw new SubtitlesProviderNeedsReselectError(providerNeedsReselectTitle(resolution.provider))
  }
  const providerRef = resolution.status === "ok" ? resolution.ref : null
  if (!providerRef) {
    return fragments.map((f) => ({ ...f, translation: "" }))
  }

  const langConfig = config.language
  const enableAIContentAware = config.pageTranslation.enableAIContentAware
  const translationPromises = fragments.map((fragment) =>
    translateSingleSubtitle(
      fragment.text,
      langConfig,
      providerRef,
      enableAIContentAware,
      config.glossary.enabled,
      videoContext,
    ),
  )

  const results = await Promise.allSettled(translationPromises)
  const rejections = results.filter((r): r is PromiseRejectedResult => r.status === "rejected")
  const batchError = (reason: unknown) =>
    new Error(withProviderName(toFriendlyErrorMessage(reason), providerRef), {
      cause: reason,
    })
  if (rejections.length === results.length && results.length) {
    throw batchError(rejections[0]!.reason)
  }
  if (rejections.length > 0) {
    const failed = fragments.filter((_fragment, index) => results[index]!.status === "rejected")
    onLinesFailed?.(failed, batchError(rejections[0]!.reason))
  }

  return fragments.map((fragment, index) => {
    const result = results[index]
    return {
      ...fragment,
      translation: result!.status === "fulfilled" ? result!.value : "",
    }
  })
}
