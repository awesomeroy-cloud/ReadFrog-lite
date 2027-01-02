import type { LLMProviderConfig } from "@read-frog/providers"
import type { MatchedTerm } from "@/utils/glossary/types"
import type { BatchStreamFormatKind } from "@/utils/prompts/batch-stream-parser"
import type { TranslatePromptOptions, TranslatePromptResult } from "@/utils/prompts/translate"
import {
  getProviderOptionsWithOverride,
  getTopLevelReasoning,
  resolveModelId,
} from "@read-frog/providers"
import { generateText, streamText } from "ai"
import { extractAISDKErrorMessage } from "@/utils/error/extract-message"
import { createBatchStreamParser } from "@/utils/prompts/batch-stream-parser"
import { getModelById } from "@/utils/providers/model"
import { toModelInstructions } from "@/utils/providers/prompt-cache"
import { attachRequestErrorMeta, getRequestErrorMeta } from "@/utils/request/retry-policy"

const THINK_TAG_RE = /<\/think>([\s\S]*)/

export type PromptResolver<TContext = unknown> = (
  targetLang: string,
  input: string,
  options?: TranslatePromptOptions<TContext>,
) => Promise<TranslatePromptResult>

export async function aiTranslate<TContext>(
  text: string,
  targetLangName: string,
  providerConfig: LLMProviderConfig,
  promptResolver: PromptResolver<TContext>,
  options?: {
    isBatch?: boolean
    context?: TContext
    signal?: AbortSignal
    // Forwarded verbatim to the prompt resolver: the terms were resolved by the
    // context that knew the page URL, and re-resolving here would scope them
    // wrong (see `TranslatePromptOptions.glossaryTerms`).
    glossaryTerms?: readonly MatchedTerm[]
  },
) {
  const {
    id: providerId,
    model: providerModel,
    provider,
    providerOptions: userProviderOptions,
    temperature,
  } = providerConfig
  const reasoning = getTopLevelReasoning(providerConfig)
  const modelName = resolveModelId(providerModel)
  const model = await getModelById(providerId)

  const providerOptions = getProviderOptionsWithOverride(
    modelName ?? "",
    provider,
    userProviderOptions,
    reasoning,
  )
  const { systemPromptBlocks, prompt } = await promptResolver(targetLangName, text, options)

  try {
    const { text: translatedText } = await generateText({
      model,
      instructions: toModelInstructions(systemPromptBlocks, model),
      prompt,
      reasoning,
      temperature,
      providerOptions,
      abortSignal: options?.signal,
      maxRetries: 0, // Disable SDK built-in retries, let RequestQueue/BatchQueue handle it
    })

    const [, finalTranslation = translatedText] = translatedText.match(THINK_TAG_RE) || []

    return finalTranslation
  } catch (error) {
    const message = extractAISDKErrorMessage(error)
    const meta = getRequestErrorMeta(error)
    if (error instanceof Error) {
      error.message = message
      throw attachRequestErrorMeta(error, meta)
    }

    throw attachRequestErrorMeta(new Error(message), meta)
  }
}

/**
 * Streaming batch LLM translation: consumes `streamText` chunks and invokes
 * `onSegment(index, translatedText)` as soon as each paragraph's delimiter
 * completes, eliminating head-of-line blocking within multi-paragraph batches.
 */
export async function aiTranslateBatchStream<TContext>(
  text: string,
  targetLangName: string,
  providerConfig: LLMProviderConfig,
  promptResolver: PromptResolver<TContext>,
  options: {
    batchSize: number
    formatKind: BatchStreamFormatKind
    onSegment?: (index: number, segment: string) => void
    context?: TContext
    signal?: AbortSignal
    glossaryTerms?: readonly MatchedTerm[]
  },
): Promise<string> {
  const {
    id: providerId,
    model: providerModel,
    provider,
    providerOptions: userProviderOptions,
    temperature,
  } = providerConfig
  const reasoning = getTopLevelReasoning(providerConfig)
  const modelName = resolveModelId(providerModel)
  const model = await getModelById(providerId)

  const providerOptions = getProviderOptionsWithOverride(
    modelName ?? "",
    provider,
    userProviderOptions,
    reasoning,
  )
  const { systemPromptBlocks, prompt } = await promptResolver(targetLangName, text, {
    isBatch: true,
    context: options.context,
    glossaryTerms: options.glossaryTerms,
  })

  try {
    const parser = createBatchStreamParser(options.formatKind, options.batchSize, options.onSegment)
    const streamResult = streamText({
      model,
      instructions: toModelInstructions(systemPromptBlocks, model),
      prompt,
      reasoning,
      temperature,
      providerOptions,
      abortSignal: options.signal,
      maxRetries: 0,
    })

    for await (const delta of streamResult.textStream) {
      if (options.signal?.aborted) {
        throw new DOMException("stream aborted", "AbortError")
      }
      parser.push(delta)
    }

    const finishReason = await streamResult.finishReason
    if (finishReason === "length") {
      throw attachRequestErrorMeta(new Error("The AI output reached the length limit."), {
        isRetryable: false,
        kind: "output-length-limit",
      })
    }

    return parser.finish()
  } catch (error) {
    const message = extractAISDKErrorMessage(error)
    const meta = getRequestErrorMeta(error)
    if (error instanceof Error) {
      error.message = message
      throw attachRequestErrorMeta(error, meta)
    }

    throw attachRequestErrorMeta(new Error(message), meta)
  }
}
