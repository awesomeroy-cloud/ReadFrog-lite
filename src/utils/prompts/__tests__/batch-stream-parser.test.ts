import { describe, expect, it } from "vitest"
import { BatchCountMismatchError, BatchQueue } from "@/utils/request/batch-queue"
import { createBatchStreamParser } from "../batch-stream-parser"

describe("createBatchStreamParser", () => {
  it("streams separated (%%) segments immediately across arbitrary chunk boundaries", () => {
    const emitted: Array<[number, string]> = []
    const parser = createBatchStreamParser("separated", 3, (idx, seg) => emitted.push([idx, seg]))

    parser.push("第一段译文\n\n%")
    expect(emitted).toEqual([])

    parser.push("%\n\n第二段")
    expect(emitted).toEqual([[0, "第一段译文"]])

    parser.push("继续\n%%\n第三段末尾")
    expect(emitted).toEqual([
      [0, "第一段译文"],
      [1, "第二段继续"],
    ])

    expect(parser.finish()).toBe("第一段译文\n\n%%\n\n第二段继续\n%%\n第三段末尾")
  })

  it("holds emission during <think>...</think> and streams immediately after", () => {
    const emitted: Array<[number, string]> = []
    const parser = createBatchStreamParser("separated", 2, (idx, seg) => emitted.push([idx, seg]))

    parser.push("<thi")
    parser.push("nk>internal reasoning\n%%\nfake</think>\n第一段\n\n%%\n\n")
    expect(emitted).toEqual([[0, "第一段"]])

    parser.push("第二段")
    expect(parser.finish().trim()).toBe("第一段\n\n%%\n\n第二段")
  })

  it("streams numbered ([n]) subtitle segments cleanly without waiting for final cue", () => {
    const emitted: Array<[number, string]> = []
    const parser = createBatchStreamParser("numbered", 3, (idx, seg) => emitted.push([idx, seg]))

    parser.push("[1]\n第一句字幕\n第二行\n[2]\n")
    expect(emitted).toEqual([[0, "第一句字幕\n第二行"]])

    parser.push("第二句字幕\n[3]\n第三句")
    expect(emitted).toEqual([
      [0, "第一句字幕\n第二行"],
      [1, "第二句字幕"],
    ])
  })
})

describe("BatchQueue streaming segment resolution", () => {
  it("resolves earlier segments before the full batch finishes and only retries unsettled tail on mismatch", async () => {
    const fallbackItems: string[] = []
    let releaseBatch!: () => void
    const batchGate = new Promise<void>((resolve) => {
      releaseBatch = resolve
    })

    const queue = new BatchQueue<string, string>({
      maxCharactersPerBatch: 1000,
      maxItemsPerBatch: 3,
      batchDelay: 0,
      maxRetries: 0,
      enableFallbackToIndividual: true,
      enableBinarySplitOnMismatch: true,
      getBatchKey: () => "k",
      getCharacters: (s) => s.length,
      executeBatch: async (items, _meta, onSegment) => {
        // Stream item 0 immediately while items 1 & 2 are still generating.
        onSegment?.(0, `streamed:${items[0]}`)
        await batchGate
        // Simulate truncation: only 2 results returned for 3 items!
        throw new BatchCountMismatchError(3, 2)
      },
      executeIndividual: async (item) => {
        fallbackItems.push(item)
        return `fallback:${item}`
      },
    })

    const p0 = queue.enqueue("a")
    const p1 = queue.enqueue("b")
    const p2 = queue.enqueue("c")

    // Item 0 MUST already resolve while the batch is still blocked on batchGate!
    await expect(p0).resolves.toBe("streamed:a")

    releaseBatch()
    await expect(p1).resolves.toBe("fallback:b")
    await expect(p2).resolves.toBe("fallback:c")

    // Item 0 was never re-requested in fallback!
    expect(fallbackItems).toEqual(["b", "c"])
  })
})
