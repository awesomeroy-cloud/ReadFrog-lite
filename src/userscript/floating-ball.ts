import type { UserscriptConfig } from "./platform/storage"
import readFrogLogo from "@/assets/icons/read-frog.png"

export interface FloatingBallCallbacks {
  getConfig: () => UserscriptConfig
  onToggleTranslate: () => void
  onToggleDisplayMode: () => void
  onOpenSettings: () => void
}

export class UserscriptFloatingBall {
  private host: HTMLDivElement
  private shadow: ShadowRoot
  private tab: HTMLDivElement
  private mainBtn: HTMLButtonElement
  private activeDot: HTMLSpanElement
  private modeBtn: HTMLButtonElement
  private translateBtn: HTMLButtonElement
  private dragging = false
  private moved = false
  private startY = 0
  private startTop = 0

  constructor(private readonly callbacks: FloatingBallCallbacks) {
    this.host = document.createElement("div")
    this.host.id = "rf-us-floating-host"
    this.host.style.cssText =
      "position:fixed;right:0;top:66%;z-index:2147483645;user-select:none;touch-action:none;"
    this.shadow = this.host.attachShadow({ mode: "open" })

    const style = document.createElement("style")
    style.textContent = `
      :host {
        --rf-surface: #ffffff;
        --rf-surface-hover: #f4f4f5;
        --rf-border: rgba(24, 24, 27, 0.12);
        --rf-text: #18181b;
        --rf-muted: #52525b;
        --rf-shadow: 0 10px 30px rgba(0, 0, 0, 0.14);
        --rf-brand: #16a34a;
      }
      @media (prefers-color-scheme: dark) {
        :host {
          --rf-surface: #171717;
          --rf-surface-hover: #262626;
          --rf-border: rgba(255, 255, 255, 0.14);
          --rf-text: #f4f4f5;
          --rf-muted: #a1a1aa;
          --rf-shadow: 0 12px 34px rgba(0, 0, 0, 0.5);
        }
      }
      .wrap {
        position: relative;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      .tab {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 44px;
        height: 44px;
        border: 1px solid var(--rf-border);
        border-right: 0;
        border-radius: 20px 0 0 20px;
        background: var(--rf-surface);
        box-shadow: var(--rf-shadow);
        transform: translateX(18px);
        opacity: 0.68;
        transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
      }
      .wrap:hover .tab,
      .tab.active {
        transform: translateX(0);
        opacity: 1;
      }
      .main-btn {
        position: relative;
        width: 100%;
        height: 100%;
        padding: 0;
        border: none;
        background: transparent;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: grab;
      }
      .main-btn img {
        width: 26px;
        height: 26px;
        border-radius: 6px;
        pointer-events: none;
        display: block;
      }
      .active-dot {
        position: absolute;
        left: 6px;
        bottom: 6px;
        width: 13px;
        height: 13px;
        border-radius: 999px;
        background: var(--rf-brand);
        color: #fff;
        font-size: 9px;
        font-weight: 700;
        line-height: 13px;
        text-align: center;
        border: 1.5px solid var(--rf-surface);
        display: none;
      }
      .tab.active .active-dot {
        display: block;
      }
      .menu {
        position: absolute;
        right: 52px;
        top: 50%;
        transform: translateY(-50%) translateX(4px);
        min-width: 160px;
        padding: 5px;
        border-radius: 12px;
        background: var(--rf-surface);
        border: 1px solid var(--rf-border);
        box-shadow: var(--rf-shadow);
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.16s ease, transform 0.16s ease;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .wrap:hover .menu {
        opacity: 1;
        pointer-events: auto;
        transform: translateY(-50%) translateX(0);
      }
      .menu button {
        width: 100%;
        text-align: left;
        border: none;
        border-radius: 8px;
        padding: 7px 10px;
        background: transparent;
        color: var(--rf-text);
        font-size: 12.5px;
        cursor: pointer;
        white-space: nowrap;
      }
      .menu button:hover {
        background: var(--rf-surface-hover);
      }
      .sep {
        height: 1px;
        background: var(--rf-border);
        margin: 2px 4px;
      }
    `

    const wrap = document.createElement("div")
    wrap.className = "wrap"

    this.tab = document.createElement("div")
    this.tab.className = "tab"

    this.mainBtn = document.createElement("button")
    this.mainBtn.type = "button"
    this.mainBtn.className = "main-btn"
    this.mainBtn.title = "Read Frog Lite（点击翻译/恢复，拖动调整位置）"
    const img = document.createElement("img")
    img.src = readFrogLogo
    img.alt = "Read Frog"

    this.activeDot = document.createElement("span")
    this.activeDot.className = "active-dot"
    this.activeDot.textContent = "✓"

    this.mainBtn.append(img, this.activeDot)
    this.tab.append(this.mainBtn)

    const menu = document.createElement("div")
    menu.className = "menu"

    this.translateBtn = document.createElement("button")
    this.translateBtn.type = "button"
    this.translateBtn.textContent = "翻译页面 (Alt+T)"
    this.translateBtn.onclick = () => this.callbacks.onToggleTranslate()

    this.modeBtn = document.createElement("button")
    this.modeBtn.type = "button"
    this.modeBtn.onclick = () => this.callbacks.onToggleDisplayMode()

    const sep = document.createElement("div")
    sep.className = "sep"

    const settingsBtn = document.createElement("button")
    settingsBtn.type = "button"
    settingsBtn.textContent = "打开设置"
    settingsBtn.onclick = () => this.callbacks.onOpenSettings()

    menu.append(this.translateBtn, this.modeBtn, sep, settingsBtn)
    wrap.append(menu, this.tab)
    this.shadow.append(style, wrap)

    this.mainBtn.addEventListener("pointerdown", this.handlePointerDown)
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
  }

  setActive(active: boolean) {
    this.tab.classList.toggle("active", active)
    this.translateBtn.textContent = active ? "恢复原文 (Alt+T)" : "翻译页面 (Alt+T)"
  }

  private handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    this.dragging = true
    this.moved = false
    this.startY = e.clientY
    this.startTop = this.host.getBoundingClientRect().top
    window.addEventListener("pointermove", this.handlePointerMove)
    window.addEventListener("pointerup", this.handlePointerUp)
  }

  private handlePointerMove = (e: PointerEvent) => {
    if (!this.dragging) return
    const dy = e.clientY - this.startY
    if (Math.abs(dy) > 5) this.moved = true
    const maxTop = Math.max(20, window.innerHeight - 60)
    this.host.style.top = `${Math.min(maxTop, Math.max(20, this.startTop + dy))}px`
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
