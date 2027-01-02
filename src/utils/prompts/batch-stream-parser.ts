import { BATCH_SEPARATOR, BATCH_SEPARATOR_LINE_PATTERN } from "@/utils/constants/prompt"

export type BatchStreamFormatKind = "separated" | "numbered"

export interface BatchStreamParser {
  /** Feed the next streamed text delta; triggers `onSegment` as soon as a segment finishes. */
  push: (delta: string) => void
  /** Finalize stream and return full text with any leading `<think>...</think>` removed. */
  finish: () => string
}

const THINK_OPEN = "<think>"
const THINK_CLOSE = "</think>"
const NUMBERED_MARKER_LINE_RE = /(?:^|\r?\n)[ \t]*\[(\d+)\][ \t]*(?:\r?\n|$)/g

function cleanNumberedSegment(raw: string): string {
  return raw
    .split(/\r?\n/)
    .filter((line) => line.trim() !== BATCH_SEPARATOR)
    .join("\n")
    .trim()
}

/**
 * Incremental streaming parser for multi-item LLM translation batches.
 *
 * Emits completed segments `0 .. expectedCount - 2` immediately as their
 * trailing delimiter (`%%` standalone line or next `[n+1]` numbered header)
 * streams in, eliminating head-of-line blocking within a batch while keeping
 * the final segment and overall count validated authoritatively at stream end.
 */
export function createBatchStreamParser(
  kind: BatchStreamFormatKind,
  expectedCount: number,
  onSegment?: (index: number, segment: string) => void,
): BatchStreamParser {
  let rawAll = ""
  let thinkResolved = false
  let contentStartOffset = 0
  let cursor = 0
  let emittedCount = 0
  let numberedStarted = false
  let numberedContentStart = 0

  const canEmitMore = () => onSegment !== undefined && emittedCount < expectedCount - 1

  const resolveThinkPrefix = (): boolean => {
    if (thinkResolved) return true
    const trimmedStart = rawAll.length - rawAll.trimStart().length
    const leading = rawAll.slice(trimmedStart)
    if (leading.length === 0) return false

    if (leading.startsWith(THINK_OPEN)) {
      const closeIdx = rawAll.indexOf(THINK_CLOSE, trimmedStart + THINK_OPEN.length)
      if (closeIdx === -1) return false
      contentStartOffset = closeIdx + THINK_CLOSE.length
      cursor = contentStartOffset
      thinkResolved = true
      return true
    }

    // Still could be a partial prefix of `<think>` (e.g. "<", "<th")
    if (THINK_OPEN.startsWith(leading)) {
      return false
    }

    contentStartOffset = 0
    cursor = 0
    thinkResolved = true
    return true
  }

  const drainSeparated = (): void => {
    while (canEmitMore()) {
      const slice = rawAll.slice(cursor)
      const match = BATCH_SEPARATOR_LINE_PATTERN.exec(slice)
      if (!match) break
      const segment = slice.slice(0, match.index).trim()
      cursor += match.index + match[0].length
      const idx = emittedCount++
      onSegment!(idx, segment)
    }
  }

  const drainNumbered = (): void => {
    if (!canEmitMore()) return
    const body = rawAll.slice(contentStartOffset)

    if (!numberedStarted) {
      NUMBERED_MARKER_LINE_RE.lastIndex = 0
      const first = NUMBERED_MARKER_LINE_RE.exec(body)
      if (!first) return
      // Only stream numbered format when it starts cleanly with `[1]` on its own line.
      if (Number(first[1]) !== 1 || body.slice(0, first.index).trim() !== "") return
      numberedStarted = true
      numberedContentStart = first.index + first[0].length
    }

    while (canEmitMore()) {
      const expectedNextNumber = emittedCount + 2
      NUMBERED_MARKER_LINE_RE.lastIndex = numberedContentStart
      const next = NUMBERED_MARKER_LINE_RE.exec(body)
      if (!next) break
      if (Number(next[1]) !== expectedNextNumber) {
        // Out-of-order marker: stop speculative emission and let final parse decide.
        emittedCount = expectedCount
        break
      }
      const segment = cleanNumberedSegment(body.slice(numberedContentStart, next.index))
      numberedContentStart = next.index + next[0].length
      const idx = emittedCount++
      onSegment!(idx, segment)
    }
  }

  return {
    push(delta: string) {
      if (!delta) return
      rawAll += delta
      if (!canEmitMore()) return
      if (!resolveThinkPrefix()) return
      if (kind === "separated") {
        drainSeparated()
      } else {
        drainNumbered()
      }
    },
    finish(): string {
      const closeIdx = rawAll.lastIndexOf(THINK_CLOSE)
      if (closeIdx !== -1) {
        return rawAll.slice(closeIdx + THINK_CLOSE.length)
      }
      return rawAll
    },
  }
}
