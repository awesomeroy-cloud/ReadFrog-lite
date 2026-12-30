import type { LanguageTag } from "@read-frog/definitions"
import type { AISDKReasoning } from "@read-frog/providers"
import type { JSONValue } from "ai"
import type { SelectionToolbarInlineError } from "@/components/ui/selection-popover/inline-error"
import type { ThinkingSnapshot } from "@/types/background-stream"
import type { Config } from "@/types/config/config"
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import type { CachedWebPageContext } from "@/utils/host/translate/webpage-context"
import type { CustomActionProviderRef } from "@/utils/providers/provider-registry"
import { LANGUAGE_ENGLISH_NAMES } from "@read-frog/definitions"
import {
  getProviderOptionsWithOverride,
  getTopLevelReasoning,
  resolveModelId,
} from "@read-frog/providers"
import { createSelectionToolbarPrecheckError } from "@/components/ui/selection-popover/inline-error"
import { isCustomActionConsistent } from "@/types/config/selection-toolbar"
import {
  getModelOutputFields,
  getSelectionOutputValues,
  withSelectionOutputValues,
} from "@/utils/constants/custom-action"
import { streamBackgroundStructuredObject } from "@/utils/content-script/background-stream-client"
import { getSourceDocumentTitle } from "@/utils/content/document-title"
import {
  buildSelectionToolbarCustomActionSystemPrompt,
  replaceSelectionToolbarCustomActionPromptTokens,
  truncateContextTextForCustomAction,
} from "@/utils/custom-action-prompt"

export interface SelectionToolbarCustomActionRequestSlice {
  language: Config["language"]
  action: SelectionToolbarCustomAction | null
  provider: CustomActionProviderRef | null
}

export interface CustomActionExecutionContext {
  action: SelectionToolbarCustomAction
  provider: CustomActionProviderRef
  targetCode: LanguageTag
  promptTokens: {
    selection: string
    paragraphs: string
    targetLanguage: string
    webTitle: string
    webUrl: string
    webContent: string
  }
}

interface CustomActionExecutionPlan {
  error: SelectionToolbarInlineError | null
  executionContext: CustomActionExecutionContext | null
}

export interface CustomActionExecutionRequest {
  key: string
  selectionValues: Record<string, string>
  payload: {
    outputSchema: Array<{
      name: string
      type: SelectionToolbarCustomAction["outputSchema"][number]["type"]
    }>
    prompt: string
    providerId: string
    providerOptions?: Record<string, Record<string, JSONValue>>
    reasoning?: AISDKReasoning
    instructions: string
    temperature?: number
  }
}

function normalizeExecutionKeyValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(normalizeExecutionKeyValue)
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, nestedValue]) => nestedValue !== undefined)
        .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey))
        .map(([key, nestedValue]) => [key, normalizeExecutionKeyValue(nestedValue)]),
    )
  }
  return value
}

function stringifyExecutionRequestKey(value: Record<string, unknown>) {
  return JSON.stringify(normalizeExecutionKeyValue(value))
}

export function buildCustomActionExecutionPlan(
  customActionRequest: SelectionToolbarCustomActionRequestSlice,
  cleanSelection: string,
  contextText: string,
  webPageContext?: CachedWebPageContext | null,
): CustomActionExecutionPlan {
  const action = customActionRequest.action
  if (!action) {
    return {
      error: createSelectionToolbarPrecheckError("customAction", "actionUnavailable"),
      executionContext: null,
    }
  }
  if (!isCustomActionConsistent(action)) {
    return {
      error: createSelectionToolbarPrecheckError("customAction", "actionInvalid"),
      executionContext: null,
    }
  }
  if (!cleanSelection) {
    return {
      error: createSelectionToolbarPrecheckError("customAction", "missingSelection"),
      executionContext: null,
    }
  }
  const provider = customActionRequest.provider
  if (!provider) {
    return {
      error: createSelectionToolbarPrecheckError("customAction", "providerUnavailable"),
      executionContext: null,
    }
  }
  if (!provider.config.enabled) {
    return {
      error: createSelectionToolbarPrecheckError("customAction", "providerDisabled"),
      executionContext: null,
    }
  }
  if (webPageContext === undefined) {
    return { error: null, executionContext: null }
  }

  return {
    error: null,
    executionContext: {
      action,
      provider,
      targetCode: customActionRequest.language.targetCode,
      promptTokens: {
        selection: cleanSelection,
        paragraphs: truncateContextTextForCustomAction(contextText || cleanSelection),
        targetLanguage: LANGUAGE_ENGLISH_NAMES[customActionRequest.language.targetCode],
        webTitle: webPageContext?.webTitle ?? getSourceDocumentTitle(),
        webUrl: webPageContext?.url ?? window.location.href,
        webContent: webPageContext?.webContent || "",
      },
    },
  }
}

export function buildCustomActionExecutionRequest({
  executionContext,
  popoverSessionKey = 0,
  rerunNonce = 0,
}: {
  executionContext: CustomActionExecutionContext
  popoverSessionKey?: number
  rerunNonce?: number
}): CustomActionExecutionRequest {
  const { action, provider, promptTokens } = executionContext
  const modelFields = getModelOutputFields(action.outputSchema)
  const systemPrompt = buildSelectionToolbarCustomActionSystemPrompt(
    action.systemPrompt,
    promptTokens,
    modelFields,
  )
  const prompt = replaceSelectionToolbarCustomActionPromptTokens(action.prompt, promptTokens)
  const outputSchema = modelFields.map(({ name, type }) => ({ name, type }))
  const modelName = resolveModelId(provider.config.model) ?? ""
  const reasoning = getTopLevelReasoning(provider.config)
  const providerOptions = getProviderOptionsWithOverride(
    modelName,
    provider.config.provider,
    provider.config.providerOptions,
    reasoning,
  )

  return {
    key: stringifyExecutionRequestKey({
      actionId: action.id,
      model: provider.config.model,
      outputSchema: action.outputSchema.map(({ description, name, source, type }) => ({
        description,
        name,
        source,
        type,
      })),
      popoverSessionKey,
      prompt,
      promptTokens,
      provider: provider.config.provider,
      providerId: provider.id,
      providerOptions,
      reasoning,
      rerunNonce,
      instructions: systemPrompt,
      temperature: provider.config.temperature,
    }),
    selectionValues: getSelectionOutputValues(action.outputSchema, promptTokens.selection),
    payload: {
      providerId: provider.id,
      instructions: systemPrompt,
      prompt,
      outputSchema,
      providerOptions,
      reasoning,
      temperature: provider.config.temperature,
    },
  }
}

export interface CustomActionAnswer {
  output: Record<string, unknown> | null
  thinking: ThinkingSnapshot
}

export async function runCustomActionExecution(
  request: CustomActionExecutionRequest,
  {
    signal,
    onChunk,
  }: {
    signal?: AbortSignal
    onChunk?: (partial: CustomActionAnswer) => void
  } = {},
): Promise<CustomActionAnswer> {
  const withSelection = ({
    output,
    thinking,
  }: {
    output: Record<string, unknown>
    thinking: ThinkingSnapshot
  }): CustomActionAnswer => ({
    output: withSelectionOutputValues(output, request.selectionValues),
    thinking,
  })
  const answer = await streamBackgroundStructuredObject(request.payload, {
    signal,
    onChunk: (partial) => onChunk?.(withSelection(partial)),
  })
  return withSelection(answer)
}
