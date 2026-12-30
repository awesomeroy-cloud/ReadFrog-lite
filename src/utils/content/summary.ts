import type { BackgroundGenerateTextPayload } from "@/types/background-generate-text"
import type { PromptableProviderRef } from "@/utils/providers/provider-ref"
import { createLogger } from "@/utils/logging/logger"
import { getArticleSummaryPrompt } from "@/utils/prompts/summary"
import { cleanText, MAX_TEXT_LENGTH } from "./utils"

const log = createLogger("content/summary")

const MAX_TITLE_LENGTH = 200

export async function generateArticleSummary(
  title: string,
  textContent: string,
  routing: { providerRef: PromptableProviderRef },
  options: {
    signal?: AbortSignal
    generate: (
      payload: BackgroundGenerateTextPayload,
      runOptions: { signal?: AbortSignal },
    ) => Promise<string>
  },
): Promise<string | null> {
  const preparedText = cleanText(textContent, MAX_TEXT_LENGTH)
  if (!preparedText) {
    return null
  }

  try {
    const { systemPrompt, prompt } = getArticleSummaryPrompt(
      cleanText(title, MAX_TITLE_LENGTH),
      preparedText,
    )
    const summary = await options.generate(
      { providerRef: routing.providerRef, instructions: systemPrompt, prompt },
      { signal: options.signal },
    )
    const cleanedSummary = summary.trim()
    log.debug("Generated article summary", { text: cleanedSummary })
    return cleanedSummary
  } catch (error) {
    log.error("Failed to generate article summary", { error })
    return null
  }
}
