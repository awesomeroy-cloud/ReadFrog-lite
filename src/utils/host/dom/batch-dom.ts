/**
 * Utility for batching DOM operations to minimize layout thrashing and style recalculations
 */

import { createLogger } from "@/utils/logging/logger"

const log = createLogger("host/dom/batch-dom")

type DOMOperation = () => void

class DOMBatcher {
  private operations: DOMOperation[] = []
  private rafId: number | null = null
  private isProcessing = false

  /**
   * Add a DOM operation to the batch queue
   */
  queue(operation: DOMOperation): void {
    this.operations.push(operation)
    this.scheduleFlush()
  }

  /**
   * Schedule a flush using requestAnimationFrame
   */
  private scheduleFlush(): void {
    if (this.rafId !== null || this.isProcessing) return

    this.rafId = requestAnimationFrame(() => {
      this.flush()
    })
  }

  /**
   * Execute all queued operations in a single batch
   */
  private flush(): void {
    this.rafId = null
    if (this.operations.length === 0) return

    this.isProcessing = true
    const ops = this.operations.splice(0)

    // Execute all operations in a single frame
    for (const op of ops) {
      try {
        op()
      } catch (error) {
        log.error("Batched DOM operation failed", { error })
      }
    }

    this.isProcessing = false

    // If new operations were queued during execution, schedule them
    if (this.operations.length > 0) {
      this.scheduleFlush()
    }
  }

  /**
   * Force flush all pending operations immediately
   */
  flushImmediate(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    // Keep flushing until all operations (including newly queued ones) are complete
    while (this.operations.length > 0) {
      this.flush()
    }
  }
}

// Singleton instance for the entire application
const domBatcher = new DOMBatcher()

/**
 * Queue a DOM operation to be executed in a batched manner
 * This helps reduce layout thrashing by grouping DOM writes together
 *
 * @example
 * // Instead of:
 * element.appendChild(child1)
 * element.appendChild(child2)
 * element.appendChild(child3)
 *
 * // Use:
 * batchDOMOperation(() => element.appendChild(child1))
 * batchDOMOperation(() => element.appendChild(child2))
 * batchDOMOperation(() => element.appendChild(child3))
 */
export function batchDOMOperation(operation: DOMOperation): void {
  domBatcher.queue(operation)
}

/**
 * Force flush all pending batched operations immediately
 * Useful for testing or when you need operations to complete synchronously
 */
export function flushBatchedOperations(): void {
  domBatcher.flushImmediate()
}

/**
 * Create a DocumentFragment for batch appending multiple nodes
 * This is useful when you need to insert multiple nodes at once
 *
 * @example
 * const fragment = createFragment()
 * fragment.appendChild(child1)
 * fragment.appendChild(child2)
 * batchDOMOperation(() => parent.appendChild(fragment))
 */
export function createFragment(ownerDocument: Document = document): DocumentFragment {
  return ownerDocument.createDocumentFragment()
}

interface LayoutFixupJob<T = unknown> {
  measure: () => T
  apply: (measurement: T) => void
  resolve: () => void
  reject: (error: unknown) => void
}

const pendingLayoutFixups: LayoutFixupJob[] = []
let layoutFixupScheduled = false

function flushLayoutFixups(): void {
  layoutFixupScheduled = false
  if (pendingLayoutFixups.length === 0) return

  const jobs = pendingLayoutFixups.splice(0)
  const measurements: Array<{ ok: true; value: unknown } | { ok: false; error: unknown }> = []

  // Phase 1 (Read): execute all layout reads back-to-back so the browser
  // computes at most ONE layout pass for the entire batch of inserted nodes.
  for (let i = 0; i < jobs.length; i++) {
    try {
      measurements.push({ ok: true, value: jobs[i]!.measure() })
    } catch (error) {
      measurements.push({ ok: false, error })
    }
  }

  // Phase 2 (Write): execute all DOM fixup writes back-to-back with zero
  // interleaved reads.
  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i]!
    const result = measurements[i]!
    if (!result.ok) {
      job.reject(result.error)
      continue
    }
    try {
      job.apply(result.value)
      job.resolve()
    } catch (error) {
      job.reject(error)
    }
  }
}

/**
 * Microtask-coalesced FastDOM Read/Write split: all concurrent callers in the
 * same microtask turn run their `measure()` reads together (sharing 1 browser
 * layout) before any `apply()` writes mutate the DOM.
 */
export function batchDOMLayoutFixup<T>(
  measure: () => T,
  apply: (measurement: T) => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    pendingLayoutFixups.push({
      measure,
      apply: apply as (measurement: unknown) => void,
      resolve,
      reject,
    })
    if (!layoutFixupScheduled) {
      layoutFixupScheduled = true
      queueMicrotask(flushLayoutFixups)
    }
  })
}
