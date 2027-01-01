import type { UserscriptConfig } from "./platform/storage"
import type { UserscriptTranslator } from "./translator"

const TRANSLATION_ATTR = "data-rf-us-translated"
const ORIGINAL_DISPLAY_ATTR = "data-rf-us-orig-display"
const TRANSLATION_CLASS = "rf-us-translation"
const BLOCK_SELECTOR = "p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, dd, dt, figcaption"
const SKIP_CLOSEST_SELECTOR =
  "code, pre, script, style, textarea, input, select, noscript, [contenteditable='true'], #rf-us-root"

function ensureStyle() {
  if (document.getElementById("rf-us-style")) return
  const style = document.createElement("style")
  style.id = "rf-us-style"
  style.textContent = `
    .${TRANSLATION_CLASS} {
      display: block;
      margin-top: 0.25em;
      padding: 0.15em 0.4em;
      border-left: 2px solid #16a34a;
      color: inherit;
      opacity: 0.92;
      font-size: 0.95em;
      line-height: 1.5;
    }
    .${TRANSLATION_CLASS}[data-rf-us-error="true"] {
      border-left-color: #dc2626;
      color: #dc2626;
      font-size: 0.85em;
    }
  `
  document.head.append(style)
}

export function shouldTranslateElement(el: Element): boolean {
  if (el.hasAttribute(TRANSLATION_ATTR)) return false
  if (el.closest(SKIP_CLOSEST_SELECTOR)) return false
  const text = el.textContent?.trim() ?? ""
  if (text.length < 2) return false
  // Skip parent blocks that contain child blocks matching our selector to avoid double translation.
  if (el.querySelector(BLOCK_SELECTOR)) return false
  return true
}

export class UserscriptPageTranslator {
  private active = false
  private observer: IntersectionObserver | null = null
  private hiddenNodes: Array<{ el: HTMLElement; originalDisplay: string | null }> = []
  private runId = 0

  constructor(
    private readonly translator: UserscriptTranslator,
    private readonly getConfig: () => UserscriptConfig,
  ) {}

  get isActive(): boolean {
    return this.active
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
    const currentRun = this.runId
    ensureStyle()

    const candidates = [...document.querySelectorAll(BLOCK_SELECTOR)].filter(shouldTranslateElement)
    if (typeof IntersectionObserver !== "function") {
      for (const el of candidates) {
        void this.translateElement(el as HTMLElement, currentRun)
      }
      return
    }

    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const target = entry.target as HTMLElement
          this.observer?.unobserve(target)
          void this.translateElement(target, currentRun)
        }
      },
      { rootMargin: "200px 0px" },
    )

    for (const el of candidates) {
      this.observer.observe(el)
    }
  }

  restore() {
    this.active = false
    this.runId++
    this.observer?.disconnect()
    this.observer = null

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
  }

  async translateElement(el: HTMLElement, runId: number): Promise<void> {
    if (!this.active || runId !== this.runId || el.hasAttribute(TRANSLATION_ATTR)) return
    const text = el.textContent?.trim() ?? ""
    if (!text) return
    el.setAttribute(TRANSLATION_ATTR, "pending")

    const config = this.getConfig()
    try {
      const translated = await this.translator.translate(text, config)
      if (!this.active || runId !== this.runId) return
      if (!translated || translated.trim() === text) {
        el.setAttribute(TRANSLATION_ATTR, "done")
        return
      }

      const span = document.createElement("span")
      span.className = TRANSLATION_CLASS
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
    } catch (error) {
      if (!this.active || runId !== this.runId) return
      const errNode = document.createElement("span")
      errNode.className = TRANSLATION_CLASS
      errNode.dataset.rfUsError = "true"
      errNode.textContent = `[翻译失败] ${error instanceof Error ? error.message : String(error)}`
      el.append(errNode)
      el.setAttribute(TRANSLATION_ATTR, "error")
    }
  }
}
