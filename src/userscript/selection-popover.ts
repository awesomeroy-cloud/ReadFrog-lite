import type { UserscriptConfig, UserscriptCustomAction } from "./platform/storage"
import type { UserscriptTranslator } from "./translator"
import type { UserscriptTTS } from "./tts"
import { renderSafeMarkdown } from "./markdown"

export class UserscriptSelectionPopover {
  private host: HTMLDivElement
  private shadow: ShadowRoot
  private toolbar: HTMLDivElement
  private actionsRow: HTMLDivElement
  private customActionsRow: HTMLDivElement
  private output: HTMLDivElement
  private stopStreamBtn: HTMLButtonElement
  private speakBtn: HTMLButtonElement
  private currentText = ""
  private isSpeaking = false
  private streamAbort: AbortController | null = null
  private selectionTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly translator: UserscriptTranslator,
    private readonly tts: UserscriptTTS,
    private readonly getConfig: () => UserscriptConfig,
    private readonly onAskAI?: (text: string) => void,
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
        max-width: min(390px, calc(100vw - 24px));
        min-width: 210px;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      .actions + .actions {
        margin-top: 5px;
        padding-top: 5px;
        border-top: 1px solid #27272a;
      }
      button {
        border: none;
        border-radius: 6px;
        background: #27272a;
        color: #f4f4f5;
        font-size: 12px;
        padding: 5px 9px;
        cursor: pointer;
        white-space: nowrap;
      }
      button:hover { background: #3f3f46; }
      button.primary { background: #16a34a; color: #fff; }
      button.primary:hover { background: #15803d; }
      button.danger { background: #991b1b; color: #fff; }
      .output {
        margin-top: 6px;
        padding: 8px 10px;
        border-radius: 6px;
        background: #09090b;
        font-size: 13px;
        line-height: 1.5;
        max-height: 260px;
        overflow-y: auto;
        word-break: break-word;
        display: none;
      }
      .output.error { color: #fca5a5; }
      .output p { margin: 0 0 4px; }
      .output ul { margin: 4px 0; padding-left: 18px; }
      .output pre { background: #18181b; padding: 6px 8px; border-radius: 6px; overflow-x: auto; }
      .output code { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; }
      .output h1, .output h2, .output h3, .output h4 { margin: 6px 0 4px; font-size: 13px; }
      .stream-bar {
        display: none;
        justify-content: flex-end;
        margin-top: 5px;
      }
      .stream-bar.show { display: flex; }
    `

    this.toolbar = document.createElement("div")
    this.toolbar.className = "panel"

    this.actionsRow = document.createElement("div")
    this.actionsRow.className = "actions"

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

    const askAiBtn = document.createElement("button")
    askAiBtn.type = "button"
    askAiBtn.textContent = "问 AI"
    askAiBtn.onclick = () => {
      if (!this.currentText) return
      const text = this.currentText
      this.hide()
      this.onAskAI?.(text)
    }

    this.actionsRow.append(translateBtn, this.speakBtn, copyBtn, askAiBtn)

    this.customActionsRow = document.createElement("div")
    this.customActionsRow.className = "actions"

    this.output = document.createElement("div")
    this.output.className = "output"

    const streamBar = document.createElement("div")
    streamBar.className = "stream-bar"
    this.stopStreamBtn = document.createElement("button")
    this.stopStreamBtn.type = "button"
    this.stopStreamBtn.className = "danger"
    this.stopStreamBtn.textContent = "停止生成"
    this.stopStreamBtn.onclick = () => this.abortStream()
    streamBar.append(this.stopStreamBtn)

    this.toolbar.append(this.actionsRow, this.customActionsRow, this.output, streamBar)
    this.shadow.append(style, this.toolbar)
  }

  mount() {
    document.body.append(this.host)
    document.addEventListener("mouseup", this.handleMouseUp)
    document.addEventListener("mousedown", this.handleMouseDown)
    document.addEventListener("selectionchange", this.handleSelectionChange)
    this.renderCustomActions()
  }

  unmount() {
    document.removeEventListener("mouseup", this.handleMouseUp)
    document.removeEventListener("mousedown", this.handleMouseDown)
    document.removeEventListener("selectionchange", this.handleSelectionChange)
    if (this.selectionTimer) clearTimeout(this.selectionTimer)
    this.abortStream()
    this.tts.stop()
    this.host.remove()
  }

  syncConfig() {
    this.renderCustomActions()
    if (!this.getConfig().selectionToolbarEnabled) {
      this.hide()
    }
  }

  private renderCustomActions() {
    this.customActionsRow.textContent = ""
    const enabled = this.getConfig().customActions.filter((a) => a.enabled)
    this.customActionsRow.style.display = enabled.length > 0 ? "flex" : "none"
    for (const action of enabled) {
      const btn = document.createElement("button")
      btn.type = "button"
      btn.textContent = action.name
      btn.onclick = () => void this.handleCustomAction(action)
      this.customActionsRow.append(btn)
    }
  }

  private abortStream() {
    if (this.streamAbort) {
      this.streamAbort.abort()
      this.streamAbort = null
    }
    this.stopStreamBtn.parentElement?.classList.remove("show")
  }

  private hide() {
    this.abortStream()
    this.host.style.display = "none"
    this.output.style.display = "none"
    this.output.textContent = ""
    this.output.classList.remove("error")
  }

  private showAt(text: string, x: number, y: number) {
    this.currentText = text
    this.renderCustomActions()
    const left = Math.min(window.innerWidth - 280, Math.max(12, x))
    const top = Math.min(window.innerHeight - 140, Math.max(12, y))
    this.host.style.left = `${left}px`
    this.host.style.top = `${top}px`
    this.host.style.display = "block"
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
    this.abortStream()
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

  private async handleCustomAction(action: UserscriptCustomAction) {
    if (!this.currentText) return
    this.abortStream()
    const controller = new AbortController()
    this.streamAbort = controller
    this.stopStreamBtn.parentElement?.classList.add("show")
    this.output.classList.remove("error")
    this.output.style.display = "block"
    this.output.textContent = "生成中…"

    const prompt = action.prompt.includes("{{text}}")
      ? action.prompt.replaceAll("{{text}}", this.currentText)
      : `${action.prompt}\n\n${this.currentText}`

    let acc = ""
    try {
      await this.translator.streamChat([{ role: "user", content: prompt }], this.getConfig(), {
        signal: controller.signal,
        onDelta: (delta) => {
          acc += delta
          this.output.innerHTML = renderSafeMarkdown(acc)
        },
      })
      if (!acc) {
        this.output.textContent = "（无输出）"
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return
      this.output.classList.add("error")
      this.output.textContent = error instanceof Error ? error.message : String(error)
    } finally {
      if (this.streamAbort === controller) {
        this.streamAbort = null
        this.stopStreamBtn.parentElement?.classList.remove("show")
      }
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
