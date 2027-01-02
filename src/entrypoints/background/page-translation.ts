import type { Config } from "@/types/config/config"
import type { TranslationTextFormat } from "@/types/config/translate"
import type { WebPagePromptContext } from "@/types/content"
import type { MatchedTerm } from "@/utils/glossary/types"
import type { SerializableProviderRef } from "@/utils/providers/provider-ref"
import { isLLMProviderConfig } from "@read-frog/providers"
import { browser } from "#imports"
import { isNoTranslationSentinel } from "@/utils/constants/prompt"
import { cleanText } from "@/utils/content/utils"
import { Sha256Hex } from "@/utils/hash"
import { executeTranslate } from "@/utils/host/translate/execute-translate"
import {
  assertHtmlAttributeMarkerIntegrity,
  hasHtmlAttributeMarkerProtocol,
  isHtmlAttributeMarkerIntegrityError,
} from "@/utils/host/translate/html-attribute-markers"
import {
  auditInlineAtomTokens,
  hasInlineAtomTokens,
} from "@/utils/host/translate/inline-atom-tokens"
import { normalizePromptContextValue } from "@/utils/host/translate/translate-text"
import { createLogger } from "@/utils/logging/logger"
import { onMessage } from "@/utils/message"
import { getTranslatePrompt } from "@/utils/prompts/translate"
import { canProviderRefGenerateText } from "@/utils/providers/provider-ref"
import {
  isTranslationCancelledError,
  TranslationCancelledError,
} from "@/utils/request/cancellation"
import {
  deleteCachedTranslationEntry,
  getCachedTranslationEntry,
  getManyCachedTranslationEntries,
  putCachedTranslationEntry,
} from "./translation-cache-store"
import { getOrGenerateTranslationContextSummary } from "./translation-context-summary"
import {
  buildTranslationScopeKey,
  createWebPageTranslationQueues,
  getLocalProviderConfig,
  getQueuedTranslationRouting,
  shouldUseBatchQueue,
  shouldUseMachineBatchQueue,
} from "./translation-queues"

const log = createLogger("background/page-translation")

interface CachedTranslationRecord {
  key: string
  translation: string
  createdAt: Date
}

async function validateCachedTranslation(
  hash: string,
  cached: CachedTranslationRecord | undefined,
  sourceText: string,
  validateHtmlAttributeMarkers: boolean,
): Promise<CachedTranslationRecord | undefined> {
  if (!cached) return undefined
  if (!validateHtmlAttributeMarkers) return cached

  try {
    assertHtmlAttributeMarkerIntegrity(sourceText, cached.translation)
    return cached
  } catch (error) {
    if (!isHtmlAttributeMarkerIntegrityError(error)) throw error

    await deleteCachedTranslationEntry(hash)
    log.warn("Deleted cached translation with invalid HTML attribute markers", { error })
    return undefined
  }
}

async function getValidatedCachedTranslation(
  hash: string,
  sourceText: string,
  validateHtmlAttributeMarkers: boolean,
): Promise<CachedTranslationRecord | undefined> {
  const cached = await getCachedTranslationEntry(hash)
  return validateCachedTranslation(hash, cached, sourceText, validateHtmlAttributeMarkers)
}

function describeProvider(providerRef: SerializableProviderRef): Record<string, string | null> {
  const { config } = providerRef
  if (!isLLMProviderConfig(config)) return { provider: config.provider }
  const { model, isCustomModel, customModel } = config.model
  return { provider: config.provider, model: isCustomModel ? customModel : model }
}

/** Register handlers synchronously while queue initialization runs in the background. */
export function setupPageTranslationHandlers(): void {
  const { queuesPromise, cancelledScopes } = createWebPageTranslationQueues()

  onMessage("getCachedTranslation", async ({ data }) => {
    return (await getCachedTranslationEntry(data.hash))?.translation ?? null
  })
  onMessage("getCachedTranslationsBatch", async ({ data }) => {
    const hits = await getManyCachedTranslationEntries(data.hashes)
    const result: Record<string, string> = {}
    for (const [key, entry] of hits) {
      result[key] = entry.translation
    }
    return result
  })
  onMessage("cacheTranslation", async ({ data }) => {
    await putCachedTranslationEntry(data.hash, data.translation)
  })

  async function processSinglePageItem(args: {
    queues: Awaited<typeof queuesPromise>
    text: string
    langConfig: Config["language"]
    providerRef: SerializableProviderRef
    scheduleAt: number
    hash: string
    textFormat?: TranslationTextFormat
    preserveLineBreaks?: boolean
    context: WebPagePromptContext
    scope: string | undefined
    forceRetranslation: boolean
    glossaryTerms?: MatchedTerm[]
    glossaryRevision?: number
    preloadedCache?: Map<string, CachedTranslationRecord>
  }): Promise<string> {
    const {
      queues: { requestQueue, batchQueue, machineBatchQueue },
      text,
      langConfig,
      providerRef,
      scheduleAt,
      hash,
      textFormat,
      preserveLineBreaks,
      context,
      scope,
      forceRetranslation,
      glossaryTerms,
      glossaryRevision,
      preloadedCache,
    } = args

    const validateHtmlAttributeMarkers =
      textFormat === "html" && hasHtmlAttributeMarkerProtocol(text)
    if (validateHtmlAttributeMarkers) {
      assertHtmlAttributeMarkerIntegrity(text, text)
    }

    // Check cache first — unless the user asked for a fresh translation. The
    // existing entry is left untouched unless the fresh request succeeds below.
    if (hash && !forceRetranslation) {
      const cached = preloadedCache
        ? await validateCachedTranslation(
            hash,
            preloadedCache.get(hash),
            text,
            validateHtmlAttributeMarkers,
          )
        : await getValidatedCachedTranslation(hash, text, validateHtmlAttributeMarkers)
      if (cached) {
        if (isNoTranslationSentinel(cached.translation)) {
          log.debug("Served a cached no-translation verdict", { text, cachedAt: cached.createdAt })
        }
        return cached.translation
      }
    }

    // The cache lookup above yielded — the session's cancel may have drained
    // the queues while this handler was suspended. Enqueueing now would park
    // an undrainable task on a dead scope, so abort instead (the content
    // side swallows this error).
    if (scope && cancelledScopes.has(scope)) {
      throw new TranslationCancelledError(scope)
    }

    let result: string
    const routing = getQueuedTranslationRouting({ providerRef })

    if (shouldUseBatchQueue(providerRef)) {
      const data = {
        text,
        langConfig,
        ...routing,
        hash,
        scheduleAt,
        context,
        // Kept off `context`, which is part of the batch key — see
        // `mergeBatchGlossaryTerms`.
        glossaryTerms,
        glossaryRevision,
        scope,
      }
      result = await batchQueue.enqueue(data)
    } else if (shouldUseMachineBatchQueue(providerRef)) {
      const localProvider = getLocalProviderConfig(providerRef)
      if (!localProvider) {
        throw new Error("Invalid local page translation provider")
      }
      result = await machineBatchQueue.enqueue({
        text,
        langConfig,
        provider: localProvider,
        hash,
        scheduleAt,
        textFormat,
        preserveLineBreaks,
        scope,
      })
    } else {
      const localProvider = getLocalProviderConfig(providerRef)
      if (!localProvider) {
        throw new Error("Invalid local page translation provider")
      }
      const thunk = (signal?: AbortSignal) =>
        executeTranslate(text, langConfig, localProvider, getTranslatePrompt, {
          textFormat,
          preserveLineBreaks,
          signal,
        })
      result = await requestQueue.enqueue(thunk, scheduleAt, hash, scope ? [scope] : undefined)
    }

    if (validateHtmlAttributeMarkers) {
      assertHtmlAttributeMarkerIntegrity(text, result)
    }

    if (isNoTranslationSentinel(result)) {
      log.debug("The model found no translation needed", { text, ...describeProvider(providerRef) })
    }

    const inlineAtomTokensIntact =
      !hasInlineAtomTokens(text) ||
      isNoTranslationSentinel(result) ||
      auditInlineAtomTokens(text, result).ok
    if (result && !inlineAtomTokensIntact) {
      log.warn("Inline atom placeholders were not preserved; result not cached")
    }

    if (result && hash && inlineAtomTokensIntact) {
      await putCachedTranslationEntry(hash, result)
    }

    return result
  }

  onMessage("enqueueTranslateRequest", async (message) => {
    const queues = await queuesPromise
    const {
      data: {
        text,
        langConfig,
        providerRef,
        scheduleAt,
        hash,
        textFormat,
        preserveLineBreaks,
        webTitle,
        webDescription,
        webContent,
        webSummary,
        sessionId,
        forceRetranslation = false,
        glossaryTerms,
        glossaryRevision,
      },
    } = message
    const scope = buildTranslationScopeKey(message.sender, sessionId)
    const context: WebPagePromptContext = {
      webTitle: normalizePromptContextValue(webTitle),
      webDescription: normalizePromptContextValue(webDescription),
      webContent: normalizePromptContextValue(webContent),
      webSummary: normalizePromptContextValue(webSummary),
    }

    return processSinglePageItem({
      queues,
      text,
      langConfig,
      providerRef,
      scheduleAt,
      hash,
      textFormat,
      preserveLineBreaks,
      context,
      scope,
      forceRetranslation,
      glossaryTerms,
      glossaryRevision,
    })
  })

  onMessage("enqueueTranslateBatch", async (message) => {
    const queues = await queuesPromise
    const {
      providerRef,
      langConfig,
      webTitle,
      webDescription,
      webContent,
      webSummary,
      sessionId,
      glossaryRevision,
      items,
    } = message.data
    const scope = buildTranslationScopeKey(message.sender, sessionId)
    const context: WebPagePromptContext = {
      webTitle: normalizePromptContextValue(webTitle),
      webDescription: normalizePromptContextValue(webDescription),
      webContent: normalizePromptContextValue(webContent),
      webSummary: normalizePromptContextValue(webSummary),
    }

    const cacheHashes = items
      .filter((item) => item.hash && !item.forceRetranslation)
      .map((item) => item.hash)
    const preloadedCache =
      cacheHashes.length > 0
        ? await getManyCachedTranslationEntries(cacheHashes)
        : new Map<string, CachedTranslationRecord>()

    return Promise.all(
      items.map(async (item) => {
        try {
          const translation = await processSinglePageItem({
            queues,
            text: item.text,
            langConfig,
            providerRef,
            scheduleAt: item.scheduleAt,
            hash: item.hash,
            textFormat: item.textFormat,
            preserveLineBreaks: item.preserveLineBreaks,
            context,
            scope,
            forceRetranslation: item.forceRetranslation ?? false,
            glossaryTerms: item.glossaryTerms,
            glossaryRevision,
            preloadedCache,
          })
          return { ok: true as const, translation }
        } catch (error) {
          return {
            ok: false as const,
            error: error instanceof Error ? error.message : String(error),
            cancelled: isTranslationCancelledError(error) || undefined,
          }
        }
      }),
    )
  })

  onMessage("getOrGenerateWebPageSummary", async (message) => {
    const { requestQueue } = await queuesPromise
    const { webTitle, webContent, providerRef } = message.data

    if (!webTitle || !webContent) {
      return null
    }

    if (!canProviderRefGenerateText(providerRef)) {
      return null
    }

    return await getOrGenerateTranslationContextSummary({
      providerRef,
      title: webTitle,
      textContent: webContent,
      cacheKeyParts: [webTitle, Sha256Hex(cleanText(webContent))],
      requestQueue,
    })
  })

  onMessage("cancelPageTranslationRequests", async (message) => {
    const scope = buildTranslationScopeKey(message.sender, message.data.sessionId)
    if (!scope) return
    // Remember the scope BEFORE any await so enqueue handlers suspended on
    // the cache lookup refuse to enqueue after this drain.
    cancelledScopes.markScope(scope)
    const { requestQueue, batchQueue, machineBatchQueue } = await queuesPromise
    // Batch queues first so pending batches cannot flush new request-queue
    // tasks between the drains.
    const cancelledBatch = batchQueue.cancelByScope(scope)
    const cancelledMachineBatch = machineBatchQueue.cancelByScope(scope)
    const cancelledRequests = requestQueue.cancelByScope(scope)
    if (cancelledBatch + cancelledMachineBatch + cancelledRequests > 0) {
      log.info("Cancelled page-translation requests", {
        count: cancelledBatch + cancelledMachineBatch + cancelledRequests,
        scope,
      })
    }
  })

  // A closed tab can never send its cancel message — sweep every scope the
  // tab ever registered (#1881).
  browser.tabs.onRemoved.addListener((tabId) => {
    const prefix = `${tabId}:`
    cancelledScopes.markPrefix(prefix)
    void queuesPromise.then(({ requestQueue, batchQueue, machineBatchQueue }) => {
      batchQueue.cancelWhere((scope) => scope.startsWith(prefix))
      machineBatchQueue.cancelWhere((scope) => scope.startsWith(prefix))
      requestQueue.cancelWhere((scope) => scope.startsWith(prefix))
    })
  })
}
