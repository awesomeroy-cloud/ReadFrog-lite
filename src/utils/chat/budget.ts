import type { ModelMessage } from "ai"
import type { ChatImageFamily } from "./images"
import {
  base64Length,
  CHAT_IMAGE_MAX_EDGE,
  CHAT_STEP_IMAGE_BYTES,
  imageTokens,
  readWebpSize,
} from "./images"
import { estimateTokens } from "./tokens"

/** How much of a conversation a model step would carry, in every unit something limits. */
export interface ContextSize {
  /** Messages, the system prompt among them. */
  messages: number
  /** Text, reasoning, and tool input and output as JSON. */
  chars: number
  /** `providerOptions` as JSON, such as Claude's thinking signatures. */
  optionChars: number
  /**
   * Tokens as `estimateTokens` counts them, and the images as their model
   * counts them (`imageTokens`). A turn sets them right by what its model
   * reported of the step before (`withTokenScale`).
   */
  tokens: number
  /** The images, as the base64 a step carries them in. */
  imageBytes: number
}

export type ContextLimits = Partial<ContextSize>

/**
 * The user's own providers say nothing of their models' context windows, which
 * run from a few thousand tokens to a million. This fits the 128,000-token
 * windows most current models have, with room for the tools and the answer. A
 * model with a smaller window refuses the step: the turn then leaves the
 * earlier tool results that are large out and sends it once more, and fails
 * when that is refused too (`getContextRecovery`). The limit itself stays as
 * it is.
 */
export const OWN_PROVIDER_CHAT_LIMITS: ContextLimits = {
  tokens: 80_000,
  imageBytes: CHAT_STEP_IMAGE_BYTES,
}

function jsonLength(value: unknown): number {
  if (value === undefined) return 0
  try {
    return JSON.stringify(value)?.length ?? 0
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

/** The texts of a message a step's character limit counts, as the server's `chatMessageChars` does. */
function messageTexts(message: ModelMessage): string[] {
  if (typeof message.content === "string") return [message.content]
  const texts: string[] = []
  for (const part of message.content) {
    switch (part.type) {
      case "text":
      case "reasoning":
        texts.push(part.text)
        break
      case "tool-call":
        texts.push(JSON.stringify(part.input) ?? "")
        break
      case "tool-result":
        texts.push(JSON.stringify(part.output) ?? "")
        break
      default:
        break
    }
  }
  return texts
}

type FileData = Extract<Exclude<ModelMessage["content"], string>[number], { type: "file" }>["data"]

/** The bytes of a file part's data, or null for data held elsewhere (a URL, a provider's reference). */
function fileBytes(data: FileData): Uint8Array | string | null {
  if (data instanceof Uint8Array || typeof data === "string") return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (typeof data === "object" && "type" in data && data.type === "data") {
    return fileBytes(data.data)
  }
  return null
}

/** An image of a message, as a step carries it and as its model counts it. */
function measureImage(data: FileData, family: ChatImageFamily): { bytes: number; tokens: number } {
  const content = fileBytes(data)
  // Kept images are WebP. Any other is counted at the largest size one is kept at.
  const size = (content !== null && readWebpSize(content)) || {
    width: CHAT_IMAGE_MAX_EDGE,
    height: CHAT_IMAGE_MAX_EDGE,
  }
  // Base64 is carried as it is; bytes are written as base64 on the way.
  const bytes =
    content === null
      ? 0
      : typeof content === "string"
        ? content.length
        : base64Length(content.length)
  return { bytes, tokens: imageTokens(family, size.width, size.height) }
}

function isImagePart(
  part: Exclude<ModelMessage["content"], string>[number],
): part is Extract<typeof part, { type: "file" }> {
  return part.type === "file" && part.mediaType.startsWith("image")
}

function messageOptionChars(message: ModelMessage): number {
  let chars = jsonLength(message.providerOptions)
  if (typeof message.content !== "string") {
    for (const part of message.content) {
      chars += jsonLength((part as { providerOptions?: unknown }).providerOptions)
    }
  }
  return chars
}

/**
 * How much a step would carry, in every unit something limits. Images are
 * counted as a model of `imageFamily` counts them, and as the bytes a step
 * carries them in.
 */
export function measureContext(
  system: string,
  messages: readonly ModelMessage[],
  tools: unknown = [],
  imageFamily: ChatImageFamily = "claude",
): ContextSize {
  let chars = system.length
  let tokens = estimateTokens(system) + estimateTokens(JSON.stringify(tools) ?? "")
  let optionChars = 0
  let imageBytes = 0
  for (const message of messages) {
    for (const text of messageTexts(message)) {
      chars += text.length
      tokens += estimateTokens(text)
    }
    if (typeof message.content !== "string") {
      for (const part of message.content) {
        if (!isImagePart(part)) continue
        const image = measureImage(part.data, imageFamily)
        imageBytes += image.bytes
        tokens += image.tokens
      }
    }
    optionChars += messageOptionChars(message)
  }
  return {
    messages: messages.length + 1,
    chars,
    optionChars,
    tokens,
    imageBytes,
  }
}

/**
 * How far a count may be from the estimate and still be taken for a count of
 * the same step. The counts measured run from 0.6 of the estimate (GPT-6 Luna,
 * English) to 2.6 times it (Claude Haiku 5.5, Thai). Some of the user's own
 * providers report other numbers, and one taken as it is would compact a
 * conversation at every turn, or never.
 */
const TOKEN_SCALE_RANGE = [0.25, 4] as const

/**
 * What a model counted for a step, its input and its output, over the estimate
 * of what that step was sent and answered.
 */
export function tokenScale(counted: number, estimated: number): number {
  const [least, most] = TOKEN_SCALE_RANGE
  return estimated > 0 ? Math.min(most, Math.max(least, counted / estimated)) : 1
}

/**
 * A size with its tokens as a model counts them, given the `tokenScale` of the
 * last step it finished. The part of the conversation that step held comes to
 * exactly the model's count, and what was added since to its estimate, scaled
 * as far as the estimate was off for that step: the same model counts the same
 * language the same way, and Claude counts a German page at 1.5 times the
 * estimate.
 */
export function withTokenScale(size: ContextSize, scale: number): ContextSize {
  return scale === 1 ? size : { ...size, tokens: Math.ceil(size.tokens * scale) }
}

/** The fullest of the limits, as a fraction: 1 is exactly at a limit. */
export function usedFraction(size: ContextSize, limits: ContextLimits): number {
  let used = 0
  for (const key of Object.keys(limits) as (keyof ContextSize)[]) {
    const limit = limits[key]
    if (limit !== undefined && limit > 0) used = Math.max(used, size[key] / limit)
  }
  return used
}

/** What a step's tool results may add, in each unit a result takes room in. */
export interface ResultRoom {
  /** Tokens as `estimateTokens` counts them. */
  tokens: number
  /** Characters as a Built-in AI step counts them (`ContextSize.chars`). */
  chars: number
}

/**
 * How much more fits before a step is fuller than `fraction` of a limit: of
 * its tokens, where `size` is as estimated and `scale` the `tokenScale` its
 * model counts by, and of its characters. Without end where nothing limits.
 */
export function roomLeft(
  size: ContextSize,
  limits: ContextLimits,
  options: { fraction: number; scale: number },
): ResultRoom {
  return {
    tokens:
      limits.tokens === undefined
        ? Number.POSITIVE_INFINITY
        : Math.floor((limits.tokens * options.fraction) / options.scale - size.tokens),
    chars:
      limits.chars === undefined
        ? Number.POSITIVE_INFINITY
        : Math.floor(limits.chars * options.fraction - size.chars),
  }
}
