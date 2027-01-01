import type { UserscriptConfig } from "./platform/storage"
import type { UserscriptTranslator } from "./translator"
import type { UserscriptTTS } from "./tts"

export class UserscriptSelectionPopover {
  private host: HTMLDivElement
  private shadow: ShadowRoot
  private toolbar: HTMLDivElement
  private output: HTMLDivElement
  private speakBtn: HTMLButtonElement
  private currentText = ""
  private isSpeaking = false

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
      .panel {
        pointer-events: auto;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        background: #18181b;
        color: #fafafa;
        border: 1px solid #3f3f46;
        border-radius: 10px;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
        padding: 6px;
        max-width: 340px;
        min-width: 180px;
      }
      .actions {
        display: flex;
        gap: 6px;
      }
      button {
        border: none;
        border-radius: 6px;
        background: #27272a;
        color: #f4f4f5;
        font-size: 12px;
        padding: 5px 10px;
        cursor: pointer;
      }
      button:hover {
        background: #3f3f46;
      }
      button.primary {
        background: #16a34a;
        color: #fff;
      }
      button.primary:hover {
        background: #15803d;
      }
      .output {
        margin-top: 6px;
        padding: 6px 8px;
        border-radius: 6px;
        background: #09090b;
        font-size: 13px;
        line-height: 1.45;
        white-space: pre-wrap;
        word-break: break-word;
        display: none;
      }
      .output.error {
        color: #f87171;
      }
    `

    this.toolbar = document.createElement("div")
    this.toolbar.className = "panel"
    const actions = document.createElement("div")
    actions.className = "actions"

    const translateBtn = document.createElement("button")
    translateBtn.className = "primary"
    translateBtn.textContent = "翻译"
    translateBtn.onclick = () => void this.handleTranslate()

    this.speakBtn = document.createElement("button")
    this.speakBtn.textContent = "朗读"
    this.speakBtn.onclick = () => void this.handleSpeak()

    const copyBtn = document.createElement("button")
    copyBtn.textContent = "复制"
    copyBtn.onclick = () => void navigator.clipboard?.writeText(this.currentText)

    actions.append(translateBtn, this.speakBtn, copyBtn)

    this.output = document.createElement("div")
    this.output.className = "output"

    this.toolbar.append(actions, this.output)
    this.shadow.append(style, this.toolbar)
  }

  mount() {
    document.body.append(this.host)
    document.addEventListener("mouseup", this.handleMouseUp)
    document.addEventListener("mousedown", this.handleMouseDown)
  }

  unmount() {
    document.removeEventListener("mouseup", this.handleMouseUp)
    document.removeEventListener("mousedown", this.handleMouseDown)
    this.tts.stop()
    this.host.remove()
  }

  private hide() {
    this.host.style.display = "none"
    this.output.style.display = "none"
    this.output.textContent = ""
    this.output.classList.remove("error")
  }

  private handleMouseDown = (event: MouseEvent) => {
    if (event.composedPath().includes(this.host)) return
    this.hide()
  }

  private handleMouseUp = (event: MouseEvent) => {
    if (!this.getConfig().selectionToolbarEnabled) return
    if (event.composedPath().includes(this.host)) return
    const selection = window.getSelection()
    const text = selection?.toString().trim() ?? ""
    if (!text) return
    this.currentText = text

    const x = Math.min(window.innerWidth - 260, Math.max(12, event.clientX))
    const y = Math.min(window.innerHeight - 120, Math.max(12, event.clientY + 14))
    this.host.style.left = `${x}px`
    this.host.style.top = `${y}px`
    this.host.style.display = "block"
    this.output.style.display = "none"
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
