import type { UserscriptConfig } from "./platform/storage"
import type { ChatMessage, UserscriptTranslator } from "./translator"
import type { UserscriptTTS } from "./tts"
import { renderSafeMarkdown } from "./markdown"

export function extractPageContent(maxChars = 12_000): string {
  const root =
    document.querySelector("article, main, [role='main']") ??
    document.body ??
    document.documentElement
  const clone = root.cloneNode(true) as Element
  for (const el of clone.querySelectorAll(
    "script, style, noscript, svg, [id^='rf-us-'], .rf-us-translation",
  )) {
    el.remove()
  }
  const text = (clone.textContent ?? "").replace(/\s+/g, " ").trim()
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text
}

export class UserscriptChatDrawer {
  private host: HTMLDivElement
  private shadow: ShadowRoot
  private messagesEl: HTMLDivElement
  private inputEl: HTMLTextAreaElement
  private contextCheck: HTMLInputElement
  private sendBtn: HTMLButtonElement
  private stopBtn: HTMLButtonElement
  private history: ChatMessage[] = []
  private abortController: AbortController | null = null
  private isOpen = false

  constructor(
    private readonly translator: UserscriptTranslator,
    private readonly tts: UserscriptTTS,
    private readonly getConfig: () => UserscriptConfig,
  ) {
    this.host = document.createElement("div")
    this.host.id = "rf-us-chat-host"
    this.host.style.cssText =
      "position:fixed;top:0;right:0;bottom:0;z-index:2147483647;display:none;"
    this.shadow = this.host.attachShadow({ mode: "open" })

    const style = document.createElement("style")
    style.textContent = `
      .drawer {
        width: min(400px, 100vw);
        height: 100vh;
        display: flex;
        flex-direction: column;
        background: #18181b;
        color: #f4f4f5;
        border-left: 1px solid #3f3f46;
        box-shadow: -12px 0 40px rgba(0, 0, 0, 0.45);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 14px;
        border-bottom: 1px solid #27272a;
      }
      .header h3 { margin: 0; font-size: 14px; font-weight: 600; }
      .header-actions { display: flex; gap: 6px; }
      .quick {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        padding: 8px 14px;
        border-bottom: 1px solid #27272a;
      }
      .messages {
        flex: 1;
        overflow-y: auto;
        padding: 12px 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .msg {
        padding: 8px 10px;
        border-radius: 8px;
        font-size: 13px;
        line-height: 1.5;
        word-break: break-word;
      }
      .msg.user {
        align-self: flex-end;
        background: #16a34a;
        color: #fff;
        max-width: 85%;
        white-space: pre-wrap;
      }
      .msg.assistant {
        align-self: flex-start;
        background: #27272a;
        color: #f4f4f5;
        max-width: 96%;
      }
      .msg.assistant p { margin: 0 0 6px; }
      .msg.assistant p:last-child { margin-bottom: 0; }
      .msg.assistant ul { margin: 4px 0; padding-left: 18px; }
      .msg.assistant pre {
        background: #09090b;
        padding: 8px;
        border-radius: 6px;
        overflow-x: auto;
      }
      .msg.assistant code {
        font-family: ui-monospace, SFMono-Regular, monospace;
        font-size: 12px;
      }
      .msg.assistant h1, .msg.assistant h2, .msg.assistant h3, .msg.assistant h4 {
        margin: 6px 0 4px;
        font-size: 13px;
      }
      .msg.error { background: rgba(220, 38, 38, 0.2); color: #fca5a5; }
      .msg-tools { display: flex; justify-content: flex-end; margin-top: 6px; gap: 4px; }
      .composer {
        padding: 10px 14px 14px;
        border-top: 1px solid #27272a;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .ctx {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: #d4d4d8;
      }
      textarea {
        width: 100%;
        box-sizing: border-box;
        min-height: 64px;
        max-height: 150px;
        resize: vertical;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid #3f3f46;
        background: #09090b;
        color: #f4f4f5;
        font-size: 13px;
        font-family: inherit;
      }
      .row { display: flex; justify-content: flex-end; gap: 6px; }
      button {
        border: 1px solid #3f3f46;
        border-radius: 6px;
        background: #27272a;
        color: #f4f4f5;
        font-size: 12px;
        padding: 5px 10px;
        cursor: pointer;
      }
      button:hover { background: #3f3f46; }
      button.primary { background: #16a34a; border-color: #16a34a; color: #fff; }
      button.danger { background: #991b1b; border-color: #991b1b; color: #fff; }
      button.tiny { font-size: 11px; padding: 2px 7px; }
      .hidden { display: none; }
    `

    const drawer = document.createElement("div")
    drawer.className = "drawer"

    const header = document.createElement("div")
    header.className = "header"
    const title = document.createElement("h3")
    title.textContent = "Read Frog AI 对话"
    const headerActions = document.createElement("div")
    headerActions.className = "header-actions"
    const clearBtn = document.createElement("button")
    clearBtn.type = "button"
    clearBtn.textContent = "清空"
    clearBtn.onclick = () => this.clear()
    const closeBtn = document.createElement("button")
    closeBtn.type = "button"
    closeBtn.textContent = "关闭"
    closeBtn.onclick = () => this.close()
    headerActions.append(clearBtn, closeBtn)
    header.append(title, headerActions)

    const quick = document.createElement("div")
    quick.className = "quick"
    for (const prompt of ["总结本页", "提炼关键要点", "翻译核心内容"]) {
      const btn = document.createElement("button")
      btn.type = "button"
      btn.textContent = prompt
      btn.onclick = () => void this.send(prompt)
      quick.append(btn)
    }

    this.messagesEl = document.createElement("div")
    this.messagesEl.className = "messages"

    const composer = document.createElement("div")
    composer.className = "composer"

    const ctxLabel = document.createElement("label")
    ctxLabel.className = "ctx"
    this.contextCheck = document.createElement("input")
    this.contextCheck.type = "checkbox"
    this.contextCheck.checked = true
    const ctxText = document.createElement("span")
    ctxText.textContent = "携带当前网页正文作为上下文"
    ctxLabel.append(this.contextCheck, ctxText)

    this.inputEl = document.createElement("textarea")
    this.inputEl.placeholder = "输入问题…（Enter 发送，Shift+Enter 换行）"
    this.inputEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault()
        void this.send(this.inputEl.value)
      }
    })

    const row = document.createElement("div")
    row.className = "row"
    this.stopBtn = document.createElement("button")
    this.stopBtn.type = "button"
    this.stopBtn.className = "danger hidden"
    this.stopBtn.textContent = "停止"
    this.stopBtn.onclick = () => this.abort()
    this.sendBtn = document.createElement("button")
    this.sendBtn.type = "button"
    this.sendBtn.className = "primary"
    this.sendBtn.textContent = "发送"
    this.sendBtn.onclick = () => void this.send(this.inputEl.value)
    row.append(this.stopBtn, this.sendBtn)

    composer.append(ctxLabel, this.inputEl, row)
    drawer.append(header, quick, this.messagesEl, composer)
    this.shadow.append(style, drawer)
  }

  mount() {
    document.body.append(this.host)
  }

  unmount() {
    this.abort()
    this.host.remove()
  }

  open(prefillText?: string) {
    this.isOpen = true
    this.host.style.display = "block"
    if (prefillText) {
      this.inputEl.value = `请解释以下内容：\n\n${prefillText}`
    }
    this.inputEl.focus()
  }

  close() {
    this.isOpen = false
    this.host.style.display = "none"
  }

  toggle() {
    if (this.isOpen) {
      this.close()
    } else {
      this.open()
    }
  }

  clear() {
    this.abort()
    this.history = []
    this.messagesEl.textContent = ""
  }

  private abort() {
    if (this.abortController) {
      this.abortController.abort()
      this.abortController = null
    }
    this.stopBtn.classList.add("hidden")
    this.sendBtn.disabled = false
  }

  private appendMessage(role: "user" | "assistant" | "error", text: string): HTMLDivElement {
    const bubble = document.createElement("div")
    bubble.className = `msg ${role}`
    if (role === "assistant") {
      bubble.innerHTML = renderSafeMarkdown(text)
    } else {
      bubble.textContent = text
    }
    this.messagesEl.append(bubble)
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight
    return bubble
  }

  async send(rawText: string) {
    const text = rawText.trim()
    if (!text) return
    this.abort()
    this.inputEl.value = ""

    this.appendMessage("user", text)
    this.history.push({ role: "user", content: text })

    const assistantBubble = this.appendMessage("assistant", "思考中…")
    const contentNode = document.createElement("div")
    assistantBubble.textContent = ""
    assistantBubble.append(contentNode)
    contentNode.textContent = "思考中…"

    const controller = new AbortController()
    this.abortController = controller
    this.stopBtn.classList.remove("hidden")
    this.sendBtn.disabled = true

    const messages: ChatMessage[] = []
    if (this.contextCheck.checked) {
      const pageContent = extractPageContent()
      if (pageContent) {
        messages.push({
          role: "system",
          content: `你是网页阅读助手，请基于以下网页内容回答用户问题（标题：${document.title}）：\n\n${pageContent}`,
        })
      }
    }
    messages.push(...this.history.slice(-16))

    let acc = ""
    try {
      await this.translator.streamChat(messages, this.getConfig(), {
        signal: controller.signal,
        onDelta: (delta) => {
          acc += delta
          contentNode.innerHTML = renderSafeMarkdown(acc)
          this.messagesEl.scrollTop = this.messagesEl.scrollHeight
        },
      })
      if (!acc) {
        contentNode.textContent = "（无响应内容）"
      } else {
        this.history.push({ role: "assistant", content: acc })
        const tools = document.createElement("div")
        tools.className = "msg-tools"
        const speakBtn = document.createElement("button")
        speakBtn.type = "button"
        speakBtn.className = "tiny"
        speakBtn.textContent = "朗读"
        speakBtn.onclick = () => void this.tts.play(acc, this.getConfig()).catch(() => {})
        const copyBtn = document.createElement("button")
        copyBtn.type = "button"
        copyBtn.className = "tiny"
        copyBtn.textContent = "复制"
        copyBtn.onclick = () => void navigator.clipboard?.writeText(acc)
        tools.append(speakBtn, copyBtn)
        assistantBubble.append(tools)
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        if (acc) this.history.push({ role: "assistant", content: acc })
        return
      }
      assistantBubble.classList.add("error")
      contentNode.textContent = error instanceof Error ? error.message : String(error)
    } finally {
      if (this.abortController === controller) {
        this.abortController = null
        this.stopBtn.classList.add("hidden")
        this.sendBtn.disabled = false
      }
    }
  }
}
