import type { PageTranslatorStatus } from "./page-translator"
import type { UserscriptConfig } from "./platform/storage"

export interface FloatingBallCallbacks {
  getConfig: () => UserscriptConfig
  onToggleTranslate: () => void
  onToggleDisplayMode: () => void
  onOpenChat: () => void
  onOpenSettings: () => void
  onToggleSubtitles: () => void
  onExportSrt: () => void
  hasSubtitles: () => boolean
}

export class UserscriptFloatingBall {
  private host: HTMLDivElement
  private shadow: ShadowRoot
  private ball: HTMLButtonElement
  private badge: HTMLSpanElement
  private menu: HTMLDivElement
  private subtitleGroup: HTMLDivElement
  private modeBtn: HTMLButtonElement
  private translateBtn: HTMLButtonElement
  private menuOpen = false
  private dragging = false
  private moved = false
  private startY = 0
  private startTop = 0

  constructor(private readonly callbacks: FloatingBallCallbacks) {
    this.host = document.createElement("div")
    this.host.id = "rf-us-floating-host"
    this.host.style.cssText =
      "position:fixed;right:14px;top:42%;z-index:2147483645;user-select:none;touch-action:none;"
    this.shadow = this.host.attachShadow({ mode: "open" })

    const style = document.createElement("style")
    style.textContent = `
      .wrap {
        position: relative;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      .ball {
        position: relative;
        width: 42px;
        height: 42px;
        border-radius: 999px;
        border: 1px solid rgba(255, 255, 255, 0.16);
        background: #18181b;
        color: #f4f4f5;
        font-size: 18px;
        cursor: grab;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
        transition: transform 0.15s ease, background 0.15s ease;
      }
      .ball:hover { transform: scale(1.06); }
      .ball.active {
        background: #16a34a;
        border-color: #22c55e;
      }
      .badge {
        position: absolute;
        top: -4px;
        right: -4px;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 999px;
        background: #f59e0b;
        color: #18181b;
        font-size: 10px;
        font-weight: 700;
        line-height: 16px;
        text-align: center;
        display: none;
      }
      .menu {
        position: absolute;
        right: 50px;
        top: 50%;
        transform: translateY(-50%);
        min-width: 168px;
        padding: 6px;
        border-radius: 10px;
        background: #18181b;
        border: 1px solid #3f3f46;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
        display: none;
        flex-direction: column;
        gap: 4px;
      }
      .menu.open { display: flex; }
      .menu button {
        width: 100%;
        text-align: left;
        border: none;
        border-radius: 6px;
        padding: 7px 10px;
        background: transparent;
        color: #f4f4f5;
        font-size: 12px;
        cursor: pointer;
        white-space: nowrap;
      }
      .menu button:hover { background: #27272a; }
      .sub-group {
        display: none;
        flex-direction: column;
        gap: 4px;
        border-top: 1px solid #27272a;
        padding-top: 4px;
      }
      .sub-group.show { display: flex; }
      .sep {
        height: 1px;
        background: #27272a;
        margin: 2px 0;
      }
    `

    const wrap = document.createElement("div")
    wrap.className = "wrap"

    this.ball = document.createElement("button")
    this.ball.type = "button"
    this.ball.className = "ball"
    this.ball.title = "陪读蛙（点击翻译/恢复，右键或长按展开菜单）"
    this.ball.textContent = "🐸"

    this.badge = document.createElement("span")
    this.badge.className = "badge"
    this.ball.append(this.badge)

    this.menu = document.createElement("div")
    this.menu.className = "menu"

    this.translateBtn = document.createElement("button")
    this.translateBtn.type = "button"
    this.translateBtn.textContent = "翻译页面 (Alt+T)"
    this.translateBtn.onclick = () => {
      this.setMenuOpen(false)
      this.callbacks.onToggleTranslate()
    }

    this.modeBtn = document.createElement("button")
    this.modeBtn.type = "button"
    this.modeBtn.onclick = () => {
      this.setMenuOpen(false)
      this.callbacks.onToggleDisplayMode()
      this.syncConfig()
    }

    const chatBtn = document.createElement("button")
    chatBtn.type = "button"
    chatBtn.textContent = "AI 网页对话 (Alt+C)"
    chatBtn.onclick = () => {
      this.setMenuOpen(false)
      this.callbacks.onOpenChat()
    }

    this.subtitleGroup = document.createElement("div")
    this.subtitleGroup.className = "sub-group"
    const subToggleBtn = document.createElement("button")
    subToggleBtn.type = "button"
    subToggleBtn.textContent = "开关双语字幕"
    subToggleBtn.onclick = () => {
      this.setMenuOpen(false)
      this.callbacks.onToggleSubtitles()
    }
    const subExportBtn = document.createElement("button")
    subExportBtn.type = "button"
    subExportBtn.textContent = "导出 SRT 字幕"
    subExportBtn.onclick = () => {
      this.setMenuOpen(false)
      this.callbacks.onExportSrt()
    }
    this.subtitleGroup.append(subToggleBtn, subExportBtn)

    const sep = document.createElement("div")
    sep.className = "sep"

    const settingsBtn = document.createElement("button")
    settingsBtn.type = "button"
    settingsBtn.textContent = "打开设置"
    settingsBtn.onclick = () => {
      this.setMenuOpen(false)
      this.callbacks.onOpenSettings()
    }

    this.menu.append(this.translateBtn, this.modeBtn, chatBtn, this.subtitleGroup, sep, settingsBtn)

    wrap.append(this.menu, this.ball)
    this.shadow.append(style, wrap)

    this.ball.addEventListener("pointerdown", this.handlePointerDown)
    this.ball.addEventListener("contextmenu", (e) => {
      e.preventDefault()
      this.setMenuOpen(!this.menuOpen)
    })
    wrap.addEventListener("mouseenter", () => this.setMenuOpen(true))
    wrap.addEventListener("mouseleave", () => this.setMenuOpen(false))
  }

  mount() {
    document.body.append(this.host)
    this.syncConfig()
  }

  unmount() {
    window.removeEventListener("pointermove", this.handlePointerMove)
    window.removeEventListener("pointerup", this.handlePointerUp)
    this.host.remove()
  }

  syncConfig() {
    const config = this.callbacks.getConfig()
    this.host.style.display = config.floatingBallEnabled ? "block" : "none"
    this.modeBtn.textContent =
      config.displayMode === "bilingual" ? "切换为：仅译文" : "切换为：双语对照"
    this.subtitleGroup.classList.toggle("show", this.callbacks.hasSubtitles())
  }

  updateStatus(status: PageTranslatorStatus) {
    this.ball.classList.toggle("active", status.active)
    this.translateBtn.textContent = status.active ? "恢复原文 (Alt+T)" : "翻译页面 (Alt+T)"
    if (status.pendingCount > 0) {
      this.badge.textContent = String(status.pendingCount)
      this.badge.style.display = "block"
    } else if (status.active && status.translatedCount > 0) {
      this.badge.textContent = String(status.translatedCount)
      this.badge.style.display = "block"
    } else {
      this.badge.style.display = "none"
    }
  }

  private setMenuOpen(open: boolean) {
    this.menuOpen = open
    if (open) {
      this.subtitleGroup.classList.toggle("show", this.callbacks.hasSubtitles())
    }
    this.menu.classList.toggle("open", open)
  }

  private handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    this.dragging = true
    this.moved = false
    this.startY = e.clientY
    const rect = this.host.getBoundingClientRect()
    this.startTop = rect.top
    window.addEventListener("pointermove", this.handlePointerMove)
    window.addEventListener("pointerup", this.handlePointerUp)
  }

  private handlePointerMove = (e: PointerEvent) => {
    if (!this.dragging) return
    const dy = e.clientY - this.startY
    if (Math.abs(dy) > 5) this.moved = true
    const maxTop = Math.max(12, window.innerHeight - 54)
    const nextTop = Math.min(maxTop, Math.max(12, this.startTop + dy))
    this.host.style.top = `${nextTop}px`
  }

  private handlePointerUp = () => {
    window.removeEventListener("pointermove", this.handlePointerMove)
    window.removeEventListener("pointerup", this.handlePointerUp)
    if (this.dragging && !this.moved) {
      this.callbacks.onToggleTranslate()
    }
    this.dragging = false
  }
}
