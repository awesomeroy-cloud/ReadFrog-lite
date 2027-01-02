import type { ProviderConfig } from "@read-frog/providers"
import type { Config } from "@/types/config/config"
import type { TranslationTextFormat } from "@/types/config/translate"
import {
  attachRequestErrorMeta,
  microsoftTranslate,
  normalizeTranslationOutput,
  reassemblePreservedLine,
  splitPreservedHtmlLines,
  splitPreservedLines,
  toGoogleLanguageCode,
  toGoogleSourceCode,
  toMicrosoftLanguageCode,
  toMicrosoftSourceCode,
} from "@read-frog/providers/translate"
import { escapeText } from "entities"
import { prepareTranslationText } from "@/utils/host/translate/text-preparation"
import { BatchCountMismatchError } from "@/utils/request/batch-queue"

const GOOGLE_TRANSLATE_HTML_URL = "https://translate-pa.googleapis.com/v1/translateHtml"
const GOOGLE_TRANSLATE_HTML_API_KEY = "AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520"
const GOOGLE_TRANSLATE_HTML_CLIENT = "wt_lib"

const GOOGLE_LINE_BREAK_MARKER_PAIR = '<br data-read-frog-lb="1">'.repeat(2)
const GOOGLE_LINE_BREAK_MARKER_UNIT = String.raw`<br data-read-frog-lb="1"\s*/?>`
const GOOGLE_LINE_BREAK_MARKER_PAIR_PATTERN = String.raw`[^\S\r\n]*(?:${GOOGLE_LINE_BREAK_MARKER_UNIT}[^\S\r\n]*){2}`
const GOOGLE_LINE_BREAK_MARKER_PAIR_SPLIT_REGEX = new RegExp(GOOGLE_LINE_BREAK_MARKER_PAIR_PATTERN)
const GOOGLE_LINE_BREAK_MARKER_PAIR_GLOBAL_REGEX = new RegExp(
  GOOGLE_LINE_BREAK_MARKER_PAIR_PATTERN,
  "g",
)
const GOOGLE_LINE_BREAK_MARKER_SINGLE_REGEX = new RegExp(
  String.raw`[^\S\r\n]*${GOOGLE_LINE_BREAK_MARKER_UNIT}[^\S\r\n]*`,
  "g",
)
const HTML_TAG_SPLIT_REGEX = /(<(?:[^>"]|"[^"]*")*>)/
const PUNCTUATION_RUN_REGEX = /([ \t]*)(?:([-=_*~#])\2{2,}|\.{4,})([ \t]*)/g
const PUNCTUATION_RUN_PLACEHOLDER_REGEX =
  /[ \t]*<span data-read-frog-run="(\d+)"\s*(?:\/>|>\s*<\/span>)[ \t]*/g

export interface MachineBatchLimits {
  maxItemsPerBatch: number
  maxCharactersPerBatch: number
}

export function isNativeBatchMachineProvider(providerConfig: ProviderConfig): boolean {
  return (
    providerConfig.provider === "google-translate" ||
    providerConfig.provider === "microsoft-translate"
  )
}

export function getMachineBatchLimits(providerConfig: ProviderConfig): MachineBatchLimits {
  switch (providerConfig.provider) {
    case "microsoft-translate":
      return { maxItemsPerBatch: 50, maxCharactersPerBatch: 10_000 }
    case "google-translate":
    default:
      return { maxItemsPerBatch: 30, maxCharactersPerBatch: 4_500 }
  }
}

function protectPunctuationRuns(requestText: string): { text: string; runs: string[] } {
  const runs: string[] = []
  const text = requestText
    .split(HTML_TAG_SPLIT_REGEX)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(
            PUNCTUATION_RUN_REGEX,
            (run, leading: string, _char: string, trailing: string) => {
              runs.push(run)
              return `${leading}<span data-read-frog-run="${runs.length - 1}"></span>${trailing}`
            },
          ),
    )
    .join("")
  return { text, runs }
}

function restorePunctuationRuns(translatedText: string, runs: string[]): string {
  if (runs.length === 0) return translatedText
  return translatedText.replace(
    PUNCTUATION_RUN_PLACEHOLDER_REGEX,
    (_placeholder, index: string) => runs[Number(index)] ?? " ",
  )
}

async function googleTranslateBatch(
  sourceTexts: string[],
  fromLang: string,
  toLang: string,
  options?: {
    textFormat?: TranslationTextFormat
    preserveLineBreaks?: boolean
    signal?: AbortSignal
  },
): Promise<string[]> {
  const isHtml = options?.textFormat === "html"
  const preparedEntries = sourceTexts.map((sourceText) => {
    let preservedLines: ReturnType<typeof splitPreservedLines> | undefined
    let requestText: string
    if (options?.preserveLineBreaks === true) {
      preservedLines = isHtml
        ? splitPreservedHtmlLines(sourceText)
        : splitPreservedLines(sourceText)
      requestText = preservedLines
        .map((line) => (isHtml ? line.content : escapeText(line.content)))
        .join(GOOGLE_LINE_BREAK_MARKER_PAIR)
    } else {
      requestText = isHtml ? sourceText : escapeText(sourceText)
    }
    const punctuationRuns = protectPunctuationRuns(requestText)
    return { preservedLines, punctuationRuns }
  })

  const resp = await fetch(GOOGLE_TRANSLATE_HTML_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json+protobuf",
      "X-Goog-API-Key": GOOGLE_TRANSLATE_HTML_API_KEY,
    },
    body: JSON.stringify([
      [preparedEntries.map((entry) => entry.punctuationRuns.text), fromLang, toLang],
      GOOGLE_TRANSLATE_HTML_CLIENT,
    ]),
    signal: options?.signal,
  }).catch((error: unknown) => {
    options?.signal?.throwIfAborted()
    const message = error instanceof Error ? error.message : String(error)
    throw attachRequestErrorMeta(
      new Error(`Network error during translation: ${message}`, { cause: error }),
      { kind: "network", isRetryable: true },
    )
  })

  if (!resp.ok) {
    const errorText = await resp.text().catch(() => "Unable to read error response")
    options?.signal?.throwIfAborted()
    throw attachRequestErrorMeta(
      new Error(
        `Translation request failed: ${resp.status} ${resp.statusText}${errorText ? ` - ${errorText}` : ""}`,
      ),
      { statusCode: resp.status, responseHeaders: resp.headers },
    )
  }

  let result: unknown
  try {
    result = await resp.json()
  } catch (error: unknown) {
    options?.signal?.throwIfAborted()
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`Failed to parse translation response: ${message}`, { cause: error })
  }

  if (!Array.isArray(result) || !Array.isArray(result[0])) {
    throw new TypeError("Unexpected response format from translation API")
  }

  const rawItems = result[0] as unknown[]
  if (rawItems.length !== sourceTexts.length) {
    throw new BatchCountMismatchError(sourceTexts.length, rawItems.length)
  }

  return rawItems.map((raw, idx) => {
    if (typeof raw !== "string") {
      throw new TypeError(`Unexpected response item at index ${idx} from translation API`)
    }
    const { preservedLines, punctuationRuns } = preparedEntries[idx]!
    const translatedText = restorePunctuationRuns(raw, punctuationRuns.runs)
    if (!preservedLines) return translatedText
    const segments = translatedText.split(GOOGLE_LINE_BREAK_MARKER_PAIR_SPLIT_REGEX)
    if (segments.length === preservedLines.length) {
      return preservedLines
        .map((line, index) =>
          line.content === ""
            ? line.prefix
            : reassemblePreservedLine(
                line,
                segments[index]!.replace(GOOGLE_LINE_BREAK_MARKER_SINGLE_REGEX, " "),
              ),
        )
        .join("\n")
    }
    return translatedText
      .replace(GOOGLE_LINE_BREAK_MARKER_PAIR_GLOBAL_REGEX, "\n")
      .replace(GOOGLE_LINE_BREAK_MARKER_SINGLE_REGEX, "\n")
  })
}

/**
 * Execute a native multi-text HTTP batch translation for machine-translation
 * providers whose wire protocols natively carry `string[]` (Google translateHtml,
 * Microsoft translatetext).
 */
export async function executeMachineBatchTranslate(
  texts: readonly string[],
  langConfig: Config["language"],
  providerConfig: ProviderConfig,
  options?: {
    textFormat?: TranslationTextFormat
    preserveLineBreaks?: boolean
    signal?: AbortSignal
  },
): Promise<string[]> {
  if (texts.length === 0) return []

  const results = new Array<string>(texts.length).fill("")
  const nonEmptyIndices: number[] = []
  const nonEmptyTexts: string[] = []

  for (let i = 0; i < texts.length; i++) {
    const prepared = prepareTranslationText(texts[i])
    if (prepared !== "") {
      nonEmptyIndices.push(i)
      nonEmptyTexts.push(prepared)
    }
  }

  if (nonEmptyTexts.length === 0) return results

  let rawTranslated: string[]
  if (providerConfig.provider === "microsoft-translate") {
    const sourceLang = toMicrosoftSourceCode(langConfig.sourceCode)
    const targetLang = toMicrosoftLanguageCode(langConfig.targetCode)
    rawTranslated = await microsoftTranslate(nonEmptyTexts, sourceLang, targetLang, {
      textFormat: options?.textFormat,
      signal: options?.signal,
    })
  } else if (providerConfig.provider === "google-translate") {
    const sourceLang = toGoogleSourceCode(langConfig.sourceCode)
    const targetLang = toGoogleLanguageCode(langConfig.targetCode)
    rawTranslated = await googleTranslateBatch(nonEmptyTexts, sourceLang, targetLang, options)
  } else {
    throw new Error(`Provider does not support native machine batching: ${providerConfig.provider}`)
  }

  if (rawTranslated.length !== nonEmptyTexts.length) {
    throw new BatchCountMismatchError(nonEmptyTexts.length, rawTranslated.length)
  }

  for (let i = 0; i < nonEmptyIndices.length; i++) {
    results[nonEmptyIndices[i]!] = normalizeTranslationOutput(
      providerConfig,
      rawTranslated[i]!,
    ).trim()
  }
  return results
}
