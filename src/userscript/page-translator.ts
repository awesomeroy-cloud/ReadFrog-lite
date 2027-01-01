import type { UserscriptConfig } from "./platform/storage"
import type { UserscriptTranslator } from "./translator"
import { isAlreadyTargetLanguage, isTranslatableText } from "./lang-detect"

const TRANSLATION_ATTR = "data-rf-us-translated"
const ORIGINAL_DISPLAY_ATTR = "data-rf-us-orig-display"
const TRANSLATION_CLASS = "rf-us-translation"
const BLOCK_SELECTOR = "p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, dd, dt, figcaption"
const SKIP_CLOSEST_SELECTOR =
  "code, pre, script, style, textarea, input, select, noscript, [contenteditable='true'], [id^='rf-us-']"

export interface PageTranslatorStatus {
  active: boolean
  translatedCount: number
  pendingCount: number
}

function ensureStyle() {
  if (document.getElementById("rf-us-style")) return
  const style = document.createElement("style")
  style.id = "rf-us-style"
  style.textContent = `
    .${TRANSLATION_CLASS} {
      display: block;
      margin-top: 0.25em;
      color: inherit;
      font-size: 0.96em;
      line-height: 1.55;
    }
    .${TRANSLATION_CLASS}[data-rf-us-style="border"] {
      padding: 0.15em 0.45em;
      border-left: 2px solid #16a34a;
      opacity: 0.94;
    }
    .${TRANSLATION_CLASS}[data-rf-us-style="underline"] {
      text-decoration: underline wavy rgba(22, 163, 74, 0.55);
      text-underline-offset: 0.25em;
    }
    .${TRANSLATION_CLASS}[data-rf-us-style="dimmed"] {
      opacity: 0.68;
      font-size: 0.92em;
    }
    .${TRANSLATION_CLASS}[data-rf-us-style="highlight"] {
      padding: 0.2em 0.5em;
      border-radius: 6px;
      background: rgba(22, 163, 74, 0.12);
    }
    .${TRANSLATION_CLASS}[data-rf-us-style="plain"] {
      opacity: 0.96;
    }
    .${TRANSLATION_CLASS}[data-rf-us-error="true"] {
      padding: 0.15em 0.45em;
      border-left: 2px solid #dc2626;
      color: #dc2626;
      font-size: 0.85em;
    }
  `
  ;(document.head || document.documentElement).append(style)
}

export function shouldTranslateElement(el: Element): boolean {
  if (el.hasAttribute(TRANSLATION_ATTR)) return false
  if (el.closest(SKIP_CLOSEST_SELECTOR)) return false
  const text = el.textContent?.trim() ?? ""
  if (!isTranslatableText(text)) return false
  if (el.querySelector(BLOCK_SELECTOR)) return false
  return true
}

export class UserscriptPageTranslator {
  private active = false
  private intersectionObserver: IntersectionObserver | null = null
  private mutationObserver: MutationObserver | null = null
  private mutationTimer: ReturnType<typeof setTimeout> | null = null
  private pendingMutations = new Set<Element>()
  private hiddenNodes: Array<{ el: HTMLElement; originalDisplay: string | null }> = []
  private runId = 0
  private translatedCount = 0
  private pendingCount = 0
  private statusListeners = new Set<(status: PageTranslatorStatus) => void>()

  constructor(
    private readonly translator: UserscriptTranslator,
    private readonly getConfig: () => UserscriptConfig,
  ) {}

  get isActive(): boolean {
    return this.active
  }

  getStatus(): PageTranslatorStatus {
    return {
      active: this.active,
      translatedCount: this.translatedCount,
      pendingCount: this.pendingCount,
    }
  }

  onStatusChange(listener: (status: PageTranslatorStatus) => void): () => void {
    this.statusListeners.add(listener)
    return () => {
      this.statusListeners.delete(listener)
    }
  }

  private emitStatus() {
    const status = this.getStatus()
    for (const listener of this.statusListeners) listener(status)
  }

  toggle(): boolean {
    if (this.active) {
      this.restore()
    } else {
      this.start()
    }
    return this.active
  }

  start() {
    if (this.active) return
    this.active = true
    this.runId++
    this.translatedCount = 0
    this.pendingCount = 0
    const currentRun = this.runId
    ensureStyle()

    const candidates = [...document.querySelectorAll(BLOCK_SELECTOR)].filter(shouldTranslateElement)
    if (typeof IntersectionObserver === "function") {
      this.intersectionObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue
            const target = entry.target as HTMLElement
            this.intersectionObserver?.unobserve(target)
            void this.translateElement(target, currentRun)
          }
        },
        { rootMargin: "600px 0px" },
      )
      for (const el of candidates) {
        this.intersectionObserver.observe(el)
      }
    } else {
      for (const el of candidates) {
        void this.translateElement(el as HTMLElement, currentRun)
      }
    }

    if (typeof MutationObserver === "function" && document.body) {
      this.mutationObserver = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (!(node instanceof Element)) continue
            if (node.classList.contains(TRANSLATION_CLASS)) continue
            if (node.id.startsWith("rf-us-")) continue
            this.pendingMutations.add(node)
          }
        }
        if (this.pendingMutations.size > 0 && !this.mutationTimer) {
          this.mutationTimer = setTimeout(() => {
            this.mutationTimer = null
            this.scanPendingMutations(currentRun)
          }, 120)
        }
      })
      this.mutationObserver.observe(document.body, { childList: true, subtree: true })
    }

    this.emitStatus()
  }

  private scanPendingMutations(runId: number) {
    if (!this.active || runId !== this.runId) return
    const roots = [...this.pendingMutations]
    this.pendingMutations.clear()

    const seen = new Set<Element>()
    for (const root of roots) {
      if (!root.isConnected) continue
      if (root.matches(BLOCK_SELECTOR) && shouldTranslateElement(root)) {
        seen.add(root)
      }
      for (const child of root.querySelectorAll(BLOCK_SELECTOR)) {
        if (shouldTranslateElement(child)) seen.add(child)
      }
    }

    for (const el of seen) {
      if (this.intersectionObserver) {
        this.intersectionObserver.observe(el)
      } else {
        void this.translateElement(el as HTMLElement, runId)
      }
    }
  }

  restore() {
    this.active = false
    this.runId++
    this.translatedCount = 0
    this.pendingCount = 0
    this.intersectionObserver?.disconnect()
    this.intersectionObserver = null
    this.mutationObserver?.disconnect()
    this.mutationObserver = null
    if (this.mutationTimer) {
      clearTimeout(this.mutationTimer)
      this.mutationTimer = null
    }
    this.pendingMutations.clear()

    for (const node of document.querySelectorAll(`.${TRANSLATION_CLASS}`)) {
      node.remove()
    }
    for (const el of document.querySelectorAll(`[${TRANSLATION_ATTR}]`)) {
      el.removeAttribute(TRANSLATION_ATTR)
    }
    for (const { el, originalDisplay } of this.hiddenNodes) {
      if (originalDisplay === null) {
        el.removeAttribute(ORIGINAL_DISPLAY_ATTR)
        el.style.removeProperty("display")
      } else {
        el.style.display = originalDisplay
      }
    }
    this.hiddenNodes = []
    this.emitStatus()
  }

  restart() {
    if (!this.active) return
    this.restore()
    this.start()
  }

  async translateElement(el: HTMLElement, runId: number): Promise<void> {
    if (!this.active || runId !== this.runId || el.hasAttribute(TRANSLATION_ATTR)) return
    const text = el.textContent?.trim() ?? ""
    if (!isTranslatableText(text)) return

    const config = this.getConfig()
    if (config.skipSameLanguage && isAlreadyTargetLanguage(text, config.targetLang)) {
      el.setAttribute(TRANSLATION_ATTR, "skipped")
      return
    }

    el.setAttribute(TRANSLATION_ATTR, "pending")
    this.pendingCount++
    this.emitStatus()

    try {
      const translated = await this.translator.translate(text, config)
      if (!this.active || runId !== this.runId) return
      if (!translated || translated.trim() === text) {
        el.setAttribute(TRANSLATION_ATTR, "done")
        return
      }

      const span = document.createElement("span")
      span.className = TRANSLATION_CLASS
      span.dataset.rfUsStyle = config.translationStyle
      span.textContent = translated

      if (config.displayMode === "translationOnly") {
        const wrapper = document.createElement("span")
        wrapper.setAttribute(ORIGINAL_DISPLAY_ATTR, "true")
        while (el.firstChild) {
          wrapper.append(el.firstChild)
        }
        wrapper.style.display = "none"
        el.append(wrapper)
        this.hiddenNodes.push({ el: wrapper, originalDisplay: null })
      }
      el.append(span)
      el.setAttribute(TRANSLATION_ATTR, "done")
      this.translatedCount++
    } catch (error) {
      if (!this.active || runId !== this.runId) return
      const errNode = document.createElement("span")
      errNode.className = TRANSLATION_CLASS
      errNode.dataset.rfUsError = "true"
      errNode.textContent = `[翻译失败] ${error instanceof Error ? error.message : String(error)}`
      el.append(errNode)
      el.setAttribute(TRANSLATION_ATTR, "error")
    } finally {
      if (runId === this.runId) {
        this.pendingCount = Math.max(0, this.pendingCount - 1)
        this.emitStatus()
      }
    }
  }
}
