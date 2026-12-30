import type { PromptInstructions } from "@/utils/prompts/instructions"
import type { PromptableProviderRef } from "@/utils/providers/provider-ref"

export interface BackgroundGenerateTextPayload {
  providerRef: PromptableProviderRef
  instructions: PromptInstructions
  prompt: string
  maxRetries?: number
}

export interface BackgroundGenerateTextResponse {
  text: string
}
