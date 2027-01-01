import type { LanguageTag } from "@read-frog/definitions"
import { detectScriptLanguage } from "../lang-detect"

export type DetectionSource = "llm" | "franc" | "fallback"

export interface DetectLanguageOptions {
  minLength?: number
  enableLLM?: boolean
}

export interface DetectLanguageResult {
  code: LanguageTag | "und"
  source: DetectionSource
}

export function detectLanguageWithSource(
  text: string,
  options?: DetectLanguageOptions,
): Promise<DetectLanguageResult> {
  const trimmed = text.trim()
  const minLength = options?.minLength ?? 10
  if (trimmed.length < minLength) {
    return Promise.resolve({ code: "und", source: "fallback" })
  }
  const detected = detectScriptLanguage(trimmed)
  if (!detected) {
    return Promise.resolve({ code: "und", source: "fallback" })
  }
  return Promise.resolve({ code: detected, source: "franc" })
}

export async function detectLanguage(
  text: string,
  options?: DetectLanguageOptions,
): Promise<LanguageTag | null> {
  const result = await detectLanguageWithSource(text, options)
  return result.code === "und" ? null : result.code
}

export function detectLanguageWithLLM(): Promise<LanguageTag | "und" | null> {
  return Promise.resolve(null)
}
