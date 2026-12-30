import type { AnnotationRegistry } from "./registry"
import type { PageHighlight } from "@/utils/chat/types"
import { getBlockText } from "./text-offsets"

export const SENTENCE_SIDE_MAX = 160

export function langOf(block: Element): string | undefined {
  return block.closest("[lang]")?.getAttribute("lang")?.trim() || undefined
}

export interface MarkedText {
  text: string
  paragraph: string
  sentence: { before: string; after: string }
}

function isWide(lang: string | undefined): boolean {
  return /^(?:ja|zh)(?:-|$)/i.test(lang ?? "")
}

function sentenceSegmenter(lang: string | undefined): Intl.Segmenter {
  try {
    return new Intl.Segmenter(lang, { granularity: "sentence" })
  } catch {
    return new Intl.Segmenter(undefined, { granularity: "sentence" })
  }
}

function sentenceAt(
  text: string,
  index: number,
  lang: string | undefined,
): { start: number; end: number } {
  if (typeof Intl.Segmenter !== "function") return { start: 0, end: text.length }
  const sentence = sentenceSegmenter(lang).segment(text.replace(/\s/gu, " ")).containing(index)
  if (!sentence) return { start: 0, end: text.length }
  return { start: sentence.index, end: sentence.index + sentence.segment.length }
}

function endOf(text: string, max: number): string {
  const characters = Array.from(text)
  if (characters.length <= max) return text
  const kept = characters.slice(-max).join("")
  const space = kept.indexOf(" ")
  return `…${space !== -1 && space < kept.length / 2 ? kept.slice(space + 1) : kept}`
}

function startOf(text: string, max: number): string {
  const characters = Array.from(text)
  if (characters.length <= max) return text
  const kept = characters.slice(0, max).join("")
  const space = kept.lastIndexOf(" ")
  return `${space > kept.length / 2 ? kept.slice(0, space) : kept}…`
}

function sentenceAround(
  text: string,
  start: number,
  end: number,
  lang: string | undefined,
  sideMax: number,
): { before: string; after: string } {
  const sentence = sentenceAt(text, start, lang)
  const max = isWide(lang) ? Math.round(sideMax / 2) : sideMax
  const before = text.slice(sentence.start, start).replace(/\s+/gu, " ").trimStart()
  const after = text.slice(end, sentence.end).replace(/\s+/gu, " ").trimEnd()
  return { before: endOf(before, max), after: startOf(after, max) }
}

function sentenceWith(
  text: string,
  start: number,
  end: number,
  lang: string | undefined,
  sideMax: number,
): string {
  const { before, after } = sentenceAround(text, start, end, lang, sideMax)
  return `${before}${text.slice(start, end).replace(/\s+/gu, " ")}${after}`
}

export function readMarkedText(block: Element, start: number, end: number): MarkedText {
  const paragraph = getBlockText(block)
  const marked = paragraph.slice(start, end)
  const text = marked.trim()
  const textStart = start + marked.length - marked.trimStart().length
  return {
    text,
    paragraph,
    sentence: sentenceAround(
      paragraph,
      textStart,
      textStart + text.length,
      langOf(block),
      SENTENCE_SIDE_MAX,
    ),
  }
}

export function readPageHighlights(registry: AnnotationRegistry): PageHighlight[] {
  return registry
    .all()
    .filter((record) => record.sourceId === "manual")
    .map((record) => ({
      id: record.id,
      text: record.surface,
      ...(record.gloss && { shown: record.gloss }),
      sentence: sentenceWith(
        getBlockText(record.block),
        record.start,
        record.end,
        langOf(record.block),
        SENTENCE_SIDE_MAX,
      ),
    }))
}
