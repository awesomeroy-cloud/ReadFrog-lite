import type { UserscriptConfig } from "./platform/storage"
import type { UserscriptTranslator } from "./translator"
import type { UserscriptTTS } from "./tts"

export class UserscriptSelectionPopover {
  private host: HTMLDivElement
  private shadow: ShadowRoot
  private output: HTMLDivElement
  private speakBtn: HTMLButtonElement
  private currentText = ""
  private isSpeaking = false
  private selectionTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly translator: UserscriptTranslator,
    private readonly tts: UserscriptTTS,
    private readonly getConfig: () => UserscriptConfig,
  ) {
    this.host = document.createElement("div")
    this.host.id = "rf-us-selection-host"
    this.host.style.cssText =
      "position:fixed;z-index:2147483646;pointer-events:none;top:0;left:0;display:none;"
    this.shadow = this.host.attachShadow({ mode: "open" })

    const style = document.createElement("style")
    style.textContent = `
      :host {
        --rf-surface: #ffffff;
        --rf-surface-sub: #f4f4f5;
        --rf-border: rgba(24, 24, 27, 0.14);
        --rf-text: #18181b;
        --rf-shadow: 0 10px 28px rgba(0, 0, 0, 0.16);
      }
      @media (prefers-color-scheme: dark) {
        :host {
          --rf-surface: #18181b;
          --rf-surface-sub: #27272a;
          --rf-border: rgba(255, 255, 255, 0.14);
          --rf-text: #f4f4f5;
          --rf-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
        }
      }
      .panel {
        pointer-events: auto;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        background: var(--rf-surface);
        color: var(--rf-text);
        border: 1px solid var(--rf-border);
        border-radius: 12px;
        box-shadow: var(--rf-shadow);
        padding: 5px;
        max-width: min(360px, calc(100vw - 24px));
        min-width: 180px;
      }
      .actions { display: flex; gap: 4px; }
      button {
        border: none;
        border-radius: 8px;
        background: transparent;
        color: var(--rf-text);
        font-size: 12px;
        font-weight: 500;
        padding: 5px 10px;
        cursor: pointer;
        white-space: nowrap;
      }
      button:hover { background: var(--rf-surface-sub); }
      button.primary { background: #16a34a; color: #fff; }
      button.primary:hover { background: #15803d; }
      .output {
        margin-top: 5px;
        padding: 8px 10px;
        border-radius: 8px;
        background: var(--rf-surface-sub);
        font-size: 13px;
        line-height: 1.5;
        white-space: pre-wrap;
        word-break: break-word;
        max-height: 220px;
        overflow-y: auto;
        display: none;
      }
      .output.error { color: #dc2626; }
    `

    const panel = document.createElement("div")
    panel.className = "panel"
    const actions = document.createElement("div")
    actions.className = "actions"

    const translateBtn = document.createElement("button")
    translateBtn.type = "button"
    translateBtn.className = "primary"
    translateBtn.textContent = "翻译"
    translateBtn.onclick = () => void this.handleTranslate()

    this.speakBtn = document.createElement("button")
    this.speakBtn.type = "button"
    this.speakBtn.textContent = "朗读"
    this.speakBtn.onclick = () => void this.handleSpeak()

    const copyBtn = document.createElement("button")
    copyBtn.type = "button"
    copyBtn.textContent = "复制"
    copyBtn.onclick = () => void navigator.clipboard?.writeText(this.currentText)

    actions.append(translateBtn, this.speakBtn, copyBtn)

    this.output = document.createElement("div")
    this.output.className = "output"

    panel.append(actions, this.output)
    this.shadow.append(style, panel)
  }

  mount() {
    document.body.append(this.host)
    document.addEventListener("mouseup", this.handleMouseUp)
    document.addEventListener("mousedown", this.handleMouseDown)
    document.addEventListener("selectionchange", this.handleSelectionChange)
  }

  unmount() {
    document.removeEventListener("mouseup", this.handleMouseUp)
    document.removeEventListener("mousedown", this.handleMouseDown)
    document.removeEventListener("selectionchange", this.handleSelectionChange)
    if (this.selectionTimer) clearTimeout(this.selectionTimer)
    this.tts.stop()
    this.host.remove()
  }

  syncConfig() {
    if (!this.getConfig().selectionToolbarEnabled) {
      this.hide()
    }
  }

  private hide() {
    this.host.style.display = "none"
    this.output.style.display = "none"
    this.output.textContent = ""
    this.output.classList.remove("error")
  }

  private showAt(text: string, x: number, y: number) {
    this.currentText = text
    const left = Math.min(window.innerWidth - 260, Math.max(12, x))
    const top = Math.min(window.innerHeight - 120, Math.max(12, y))
    this.host.style.left = `${left}px`
    this.host.style.top = `${top}px`
    this.host.style.display = "block"
    this.output.style.display = "none"
  }

  private handleMouseDown = (event: MouseEvent) => {
    if (event.composedPath().includes(this.host)) return
    this.hide()
  }

  private handleMouseUp = (event: MouseEvent) => {
    if (!this.getConfig().selectionToolbarEnabled) return
    if (event.composedPath().includes(this.host)) return
    const text = window.getSelection()?.toString().trim() ?? ""
    if (!text) return
    this.showAt(text, event.clientX, event.clientY + 14)
  }

  private handleSelectionChange = () => {
    if (!this.getConfig().selectionToolbarEnabled) return
    if (this.selectionTimer) clearTimeout(this.selectionTimer)
    this.selectionTimer = setTimeout(() => {
      const sel = window.getSelection()
      const text = sel?.toString().trim() ?? ""
      if (!text || !sel || sel.rangeCount === 0) return
      if (this.host.style.display === "block" && this.currentText === text) return
      const rect = sel.getRangeAt(0).getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) return
      this.showAt(text, rect.left, rect.bottom + 8)
    }, 350)
  }

  private async handleTranslate() {
    if (!this.currentText) return
    this.output.classList.remove("error")
    this.output.style.display = "block"
    this.output.textContent = "翻译中…"
    try {
      const result = await this.translator.translate(this.currentText, this.getConfig())
      this.output.textContent = result
    } catch (error) {
      this.output.classList.add("error")
      this.output.textContent = error instanceof Error ? error.message : String(error)
    }
  }

  private async handleSpeak() {
    if (!this.currentText) return
    if (this.isSpeaking) {
      this.tts.stop()
      this.isSpeaking = false
      this.speakBtn.textContent = "朗读"
      return
    }
    this.isSpeaking = true
    this.speakBtn.textContent = "停止"
    this.output.classList.remove("error")
    try {
      await this.tts.play(this.currentText, this.getConfig())
    } catch (error) {
      this.output.style.display = "block"
      this.output.classList.add("error")
      this.output.textContent = error instanceof Error ? error.message : String(error)
    } finally {
      this.isSpeaking = false
      this.speakBtn.textContent = "朗读"
    }
  }
}
