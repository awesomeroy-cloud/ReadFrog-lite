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
import { browser } from "#imports"
import { toastManager } from "@/components/ui/base-ui/toast"
import { isNoTranslationSentinel } from "@/utils/constants/prompt"
import { detectLanguage } from "@/utils/content/language"
import { resolveGlossaryTerms } from "@/utils/glossary/active-matcher"
import { i18n } from "@/utils/i18n"
import { createLogger } from "@/utils/logging/logger"
import { normalizePromptContextValue } from "@/utils/prompts/context-value"
import { getTranslatePrompt } from "@/utils/prompts/translate"
import { getProviderCacheIdentity, serializeProviderRef } from "@/utils/providers/provider-ref"
import {
  isUsableProviderRef,
  resolveProviderRefForCapability,
} from "@/utils/providers/provider-registry"
import { TranslationCancelledError } from "@/utils/request/cancellation"
import { Sha256Hex } from "../../hash"
import { sendMessage } from "../../message"
import {
  assertHtmlAttributeMarkerIntegrity,
  hasHtmlAttributeMarkerProtocol,
} from "./html-attribute-markers"
import { getInMemoryTranslation, storeInMemoryTranslation } from "./in-memory-translation-cache"
import { couldTextBeLanguage } from "./target-language-skip"
import { prepareTranslationText } from "./text-preparation"
import { getPageTranslationSessionId } from "./translation-session"

const log = createLogger("host/translate/translate-text")

interface PendingIpcRequest {
  text: string
  langConfig: TranslateTextOptions["langConfig"]
  providerRef: SerializableProviderRef
  scheduleAt: number
  hash: string
  textFormat: TranslationTextFormat
  preserveLineBreaks: boolean
  webTitle?: string | null
  webDescription?: string | null
  webContent?: string | null
  webSummary?: string | null
  sessionId: string
  forceRetranslation: boolean
  glossaryTerms: MatchedTerm[]
  glossaryRevision: number
  resolve: (value: string) => void
  reject: (reason: unknown) => void
}

const pendingIpcRequests: PendingIpcRequest[] = []
let ipcFlushScheduled = false

function sendSingleIpcRequest(req: PendingIpcRequest): void {
  void (async () => {
    try {
      const translation = await sendMessage("enqueueTranslateRequest", {
        text: req.text,
        langConfig: req.langConfig,
        providerRef: req.providerRef,
        scheduleAt: req.scheduleAt,
        hash: req.hash,
        textFormat: req.textFormat,
        preserveLineBreaks: req.preserveLineBreaks,
        webTitle: req.webTitle,
        webDescription: req.webDescription,
        webContent: req.webContent,
        webSummary: req.webSummary,
        sessionId: req.sessionId,
        forceRetranslation: req.forceRetranslation,
        glossaryTerms: req.glossaryTerms,
        glossaryRevision: req.glossaryRevision,
      })
      req.resolve(translation)
    } catch (error) {
      req.reject(error)
    }
  })()
}

const PAGE_TRANSLATE_BATCH_STREAM_PORT = "page-translate-batch-stream"

function trySendLlmBatchViaStreamPort(chunk: PendingIpcRequest[]): boolean {
  const connect = browser?.runtime?.connect
  if (typeof connect !== "function") return false
  // Skip port transport when sendMessage is mocked in unit tests.
  if (typeof (sendMessage as unknown as { mock?: unknown }).mock !== "undefined") return false

  let port: ReturnType<typeof connect>
  try {
    port = connect({ name: PAGE_TRANSLATE_BATCH_STREAM_PORT })
  } catch {
    return false
  }

  const head = chunk[0]!
  const settled = new Array<boolean>(chunk.length).fill(false)

  const settleError = (error: Error) => {
    for (let i = 0; i < chunk.length; i++) {
      if (!settled[i]) {
        settled[i] = true
        chunk[i]!.reject(error)
      }
    }
  }

  type StreamPortItem =
    | { index: number; ok: true; translation: string }
    | { index: number; ok: false; error: string; cancelled?: boolean }

  const applyStreamItem = (item: StreamPortItem) => {
    const req = chunk[item.index]
    if (!req || settled[item.index]) return
    settled[item.index] = true
    if (item.ok) {
      req.resolve(item.translation)
    } else if (item.cancelled) {
      req.reject(new TranslationCancelledError(req.sessionId))
    } else {
      req.reject(new Error(item.error))
    }
  }

  port.onMessage.addListener((rawMessage: unknown) => {
    const msg = rawMessage as
      | ({ type: "item" } & StreamPortItem)
      | { type: "items"; items: StreamPortItem[] }
      | { type: "done" }
      | { type: "fatal"; error: string }
      | undefined
    if (!msg) return
    if (msg.type === "items" && Array.isArray(msg.items)) {
      for (const item of msg.items) applyStreamItem(item)
    } else if (msg.type === "item") {
      applyStreamItem(msg)
    } else if (msg.type === "fatal") {
      settleError(new Error(msg.error))
    }
  })

  port.onDisconnect.addListener(() => {
    if (settled.some((done) => !done)) {
      settleError(new Error("Translation stream port disconnected"))
    }
  })

  try {
    port.postMessage({
      type: "start",
      providerRef: head.providerRef,
      langConfig: head.langConfig,
      webTitle: head.webTitle,
      webDescription: head.webDescription,
      webContent: head.webContent,
      webSummary: head.webSummary,
      sessionId: head.sessionId,
      glossaryRevision: head.glossaryRevision,
      items: chunk.map((item) => ({
        text: item.text,
        scheduleAt: item.scheduleAt,
        hash: item.hash,
        textFormat: item.textFormat,
        preserveLineBreaks: item.preserveLineBreaks,
        forceRetranslation: item.forceRetranslation,
        glossaryTerms: item.glossaryTerms,
      })),
    })
  } catch {
    try {
      port.disconnect()
    } catch {
      // Ignore disconnect errors
    }
    return false
  }

  return true
}

function getIpcBatchChunkSize(providerRef: SerializableProviderRef): number {
  const provider = providerRef.config.provider
  if (provider === "microsoft-translate") return 50
  if (provider === "google-translate") return 30
  // With streaming Port delivery, larger LLM chunks avoid per-chunk IPC
  // fragmentation while still delivering Paragraph #1 immediately on `%%`.
  return 12
}

async function flushCoalescedIpcRequests(): Promise<void> {
  ipcFlushScheduled = false
  const batch = pendingIpcRequests.splice(0)
  if (batch.length === 0) return

  // Single-item fast path: zero extra IPC overhead and 100% compatible with
  // standalone callers and unit tests mocking `enqueueTranslateRequest`.
  if (batch.length === 1) {
    sendSingleIpcRequest(batch[0]!)
    return
  }

  // Step 1: Coalesced background L1 + IDB bulkGet lookup for all non-forced items.
  const cacheableItems = batch.filter((item) => item.hash && !item.forceRetranslation)
  let remaining = batch
  if (cacheableItems.length > 0) {
    try {
      const cachedMap = await sendMessage("getCachedTranslationsBatch", {
        hashes: [...new Set(cacheableItems.map((item) => item.hash))],
      })
      if (cachedMap && typeof cachedMap === "object") {
        const misses: PendingIpcRequest[] = []
        for (const item of batch) {
          if (item.hash && !item.forceRetranslation && Object.hasOwn(cachedMap, item.hash)) {
            const hit = cachedMap[item.hash]!
            // Respect HTML attribute marker integrity: corrupted cache entries fall through
            // to the background handler so it can evict and re-translate them.
            if (item.textFormat === "html" && hasHtmlAttributeMarkerProtocol(item.text)) {
              try {
                assertHtmlAttributeMarkerIntegrity(item.text, hit)
                item.resolve(hit)
                continue
              } catch {
                misses.push(item)
                continue
              }
            }
            item.resolve(hit)
          } else {
            misses.push(item)
          }
        }
        remaining = misses
      }
    } catch {
      // Fall through to normal translation path if batch cache probe is unavailable.
    }
  }

  if (remaining.length === 0) return

  // Re-check session liveness after the async batch cache lookup so requests
  // cancelled mid-lookup are never dispatched to the background.
  const liveRemaining: PendingIpcRequest[] = []
  for (const item of remaining) {
    if (getPageTranslationSessionId() !== item.sessionId) {
      item.reject(new TranslationCancelledError(item.sessionId))
    } else {
      liveRemaining.push(item)
    }
  }
  remaining = liveRemaining

  if (remaining.length === 0) return
  if (remaining.length === 1) {
    sendSingleIpcRequest(remaining[0]!)
    return
  }

  // Step 2: Group remaining misses by shared context so webContent/providerRef/langConfig
  // are serialized ONCE per chunk instead of once per paragraph.
  const groups = new Map<string, PendingIpcRequest[]>()
  for (const item of remaining) {
    const groupKey = [
      item.sessionId,
      item.providerRef.config.id,
      item.langConfig.sourceCode,
      item.langConfig.targetCode,
      item.glossaryRevision,
      item.webTitle ?? "",
      item.webDescription ?? "",
      item.webSummary ?? "",
      item.webContent ?? "",
    ].join("\0")
    const list = groups.get(groupKey)
    if (list) list.push(item)
    else groups.set(groupKey, [item])
  }

  for (const group of groups.values()) {
    const chunkSize = getIpcBatchChunkSize(group[0]!.providerRef)
    for (let offset = 0; offset < group.length; offset += chunkSize) {
      const chunk = group.slice(offset, offset + chunkSize)
      if (chunk.length === 1) {
        sendSingleIpcRequest(chunk[0]!)
        continue
      }
      const head = chunk[0]!
      if (isLLMProviderConfig(head.providerRef.config) && trySendLlmBatchViaStreamPort(chunk)) {
        continue
      }
      void sendMessage("enqueueTranslateBatch", {
        providerRef: head.providerRef,
        langConfig: head.langConfig,
        webTitle: head.webTitle,
        webDescription: head.webDescription,
        webContent: head.webContent,
        webSummary: head.webSummary,
        sessionId: head.sessionId,
        glossaryRevision: head.glossaryRevision,
        items: chunk.map((item) => ({
          text: item.text,
          scheduleAt: item.scheduleAt,
          hash: item.hash,
          textFormat: item.textFormat,
          preserveLineBreaks: item.preserveLineBreaks,
          forceRetranslation: item.forceRetranslation,
          glossaryTerms: item.glossaryTerms,
        })),
      }).then(
        (results) => {
          if (!Array.isArray(results) || results.length !== chunk.length) {
            // Test mock or legacy handler fallback
            chunk.forEach(sendSingleIpcRequest)
            return
          }
          for (let i = 0; i < chunk.length; i++) {
            const outcome = results[i]!
            const req = chunk[i]!
            if (outcome.ok) {
              req.resolve(outcome.translation)
            } else if (outcome.cancelled) {
              req.reject(new TranslationCancelledError(req.sessionId))
            } else {
              req.reject(new Error(outcome.error))
            }
          }
        },
        (error) => {
          chunk.forEach((req) => req.reject(error))
        },
      )
    }
  }
}

function enqueueCoalescedPageTranslateRequest(
  req: Omit<PendingIpcRequest, "resolve" | "reject">,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    pendingIpcRequests.push({ ...req, resolve, reject })
    if (!ipcFlushScheduled) {
      ipcFlushScheduled = true
      queueMicrotask(() => {
        void flushCoalescedIpcRequests()
      })
    }
  })
}

export const MIN_LENGTH_FOR_SKIP_LANGUAGE_DETECTION = 10

export async function shouldSkipByLanguage(
  text: string,
  skipLanguages: LanguageTag[],
): Promise<boolean> {
  if (skipLanguages.length === 0) return false
  if (!skipLanguages.some((language) => couldTextBeLanguage(text, language))) return false
  const detectedLang = await detectLanguage(text, {
    minLength: MIN_LENGTH_FOR_SKIP_LANGUAGE_DETECTION,
    enableLLM: false,
  })
  if (!detectedLang) return false
  return skipLanguages.some((language) => isSameLanguage(language, detectedLang))
}

export { normalizePromptContextValue }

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

  const result =
    sessionId !== undefined
      ? await enqueueCoalescedPageTranslateRequest({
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
      : await sendMessage("enqueueTranslateRequest", {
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
    provider.config.provider !== "ollama"
  ) {
    toastManager.add({ type: "error", title: i18n.t("noAPIKeyConfig.warning") })
    log.info("Page translation not started: the provider has no API key")
    return false
  }

  return true
}
