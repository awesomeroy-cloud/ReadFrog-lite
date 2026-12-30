import type { UserscriptConfig, UserscriptTTSProvider } from "./platform/storage"
import type { UserscriptTTS } from "./tts"
import {
  TTS_PRESET_VOICES,
  TTS_PROVIDER_DEFAULTS,
  TTS_RECOMMENDED_MODELS,
} from "@/types/config/tts-providers"

export class UserscriptSettingsPanel {
  private host: HTMLDivElement | null = null

  constructor(
    private readonly tts: UserscriptTTS,
    private readonly getConfig: () => UserscriptConfig,
    private readonly onSave: (next: UserscriptConfig) => void,
  ) {}

  open() {
    if (this.host) {
      this.host.remove()
      this.host = null
    }
    const config = structuredClone(this.getConfig())

    const host = document.createElement("div")
    host.id = "rf-us-root"
    host.style.cssText = "position:fixed;inset:0;z-index:2147483647;"
    const shadow = host.attachShadow({ mode: "open" })

    const style = document.createElement("style")
    style.textContent = `
      .backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.55);
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      .card {
        width: min(500px, calc(100vw - 32px));
        max-height: calc(100vh - 48px);
        overflow-y: auto;
        background: #18181b;
        color: #f4f4f5;
        border: 1px solid #3f3f46;
        border-radius: 12px;
        padding: 20px;
        box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
      }
      h2 { margin: 0 0 14px; font-size: 16px; }
      h3 { margin: 16px 0 8px; font-size: 13px; color: #a1a1aa; text-transform: uppercase; letter-spacing: 0.04em; }
      label { display: block; font-size: 12px; color: #d4d4d8; margin: 8px 0 4px; }
      input, select {
        width: 100%;
        box-sizing: border-box;
        padding: 7px 10px;
        border-radius: 6px;
        border: 1px solid #3f3f46;
        background: #09090b;
        color: #f4f4f5;
        font-size: 13px;
      }
      .row { display: flex; gap: 8px; align-items: center; }
      .row input { flex: 1; }
      .check { display: flex; align-items: center; gap: 8px; margin-top: 10px; font-size: 13px; }
      .check input { width: auto; }
      .footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
      button {
        padding: 7px 12px;
        border-radius: 6px;
        border: 1px solid #3f3f46;
        background: #27272a;
        color: #f4f4f5;
        font-size: 13px;
        cursor: pointer;
      }
      button.primary { background: #16a34a; border-color: #16a34a; color: #fff; }
      .err {
        margin-top: 6px;
        padding: 6px 8px;
        border-radius: 6px;
        background: rgba(220, 38, 38, 0.16);
        color: #fca5a5;
        font-size: 12px;
        white-space: pre-wrap;
        word-break: break-all;
        display: none;
      }
      .hint { font-size: 11px; color: #a1a1aa; margin-top: 4px; }
      .hidden { display: none; }
    `

    const backdrop = document.createElement("div")
    backdrop.className = "backdrop"
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) this.close()
    })

    const card = document.createElement("div")
    card.className = "card"
    card.innerHTML = `
      <h2>Read Frog Lite 设置</h2>
      <h3>翻译设置</h3>
      <label>翻译引擎</label>
      <select id="tr-provider">
        <option value="google">Google 免费翻译</option>
        <option value="openai">OpenAI 兼容 LLM</option>
      </select>
      <div id="tr-llm-fields">
        <label>LLM Base URL</label>
        <input id="tr-url" type="url" placeholder="https://api.openai.com/v1" />
        <label>LLM API Key</label>
        <input id="tr-key" type="password" />
        <label>LLM Model</label>
        <input id="tr-model" type="text" placeholder="gpt-4o-mini" />
      </div>
      <label>目标语言</label>
      <select id="tr-lang">
        <option value="zh-CN">简体中文 (zh-CN)</option>
        <option value="en">English (en)</option>
        <option value="ja">日本語 (ja)</option>
      </select>
      <label>显示模式</label>
      <select id="tr-mode">
        <option value="bilingual">双语对照</option>
        <option value="translationOnly">仅译文</option>
      </select>
      <label class="check"><input id="sel-enabled" type="checkbox" /> 启用划词工具栏</label>

      <h3>TTS 语音设置</h3>
      <label>协议类型</label>
      <select id="tts-provider">
        <option value="browser">浏览器内置语音</option>
        <option value="gemini">Google Gemini</option>
        <option value="grok">xAI Grok</option>
        <option value="openai">OpenAI 兼容</option>
      </select>
      <div id="tts-custom-fields">
        <label>Base URL（不要包含路径或末尾斜杠）</label>
        <input id="tts-url" type="url" />
        <label>API Key</label>
        <input id="tts-key" type="password" />
        <div id="tts-model-wrap">
          <label>Model</label>
          <input id="tts-model" list="tts-model-list" />
          <datalist id="tts-model-list"></datalist>
        </div>
        <label>Voice</label>
        <div class="row">
          <input id="tts-voice" list="tts-voice-list" />
          <button id="tts-fetch-voices" type="button">获取音色</button>
        </div>
        <datalist id="tts-voice-list"></datalist>
        <div id="tts-voice-hint" class="hint"></div>
        <div id="tts-voice-err" class="err"></div>
        <div class="row" style="margin-top:10px;">
          <button id="tts-preview" type="button">试听测试</button>
        </div>
        <div id="tts-preview-err" class="err"></div>
      </div>

      <div class="footer">
        <button id="btn-cancel" type="button">取消</button>
        <button id="btn-save" class="primary" type="button">保存</button>
      </div>
    `

    const byId = (id: string) => card.querySelector(`#${id}`)!
    const trProvider = byId("tr-provider") as HTMLSelectElement
    const trLlmFields = byId("tr-llm-fields") as HTMLDivElement
    const trUrl = byId("tr-url") as HTMLInputElement
    const trKey = byId("tr-key") as HTMLInputElement
    const trModel = byId("tr-model") as HTMLInputElement
    const trLang = byId("tr-lang") as HTMLSelectElement
    const trMode = byId("tr-mode") as HTMLSelectElement
    const selEnabled = byId("sel-enabled") as HTMLInputElement
    const ttsProvider = byId("tts-provider") as HTMLSelectElement
    const ttsCustomFields = byId("tts-custom-fields") as HTMLDivElement
    const ttsUrl = byId("tts-url") as HTMLInputElement
    const ttsKey = byId("tts-key") as HTMLInputElement
    const ttsModelWrap = byId("tts-model-wrap") as HTMLDivElement
    const ttsModel = byId("tts-model") as HTMLInputElement
    const ttsModelList = byId("tts-model-list") as HTMLDataListElement
    const ttsVoice = byId("tts-voice") as HTMLInputElement
    const ttsVoiceList = byId("tts-voice-list") as HTMLDataListElement
    const ttsFetchBtn = byId("tts-fetch-voices") as HTMLButtonElement
    const ttsVoiceHint = byId("tts-voice-hint") as HTMLDivElement
    const ttsVoiceErr = byId("tts-voice-err") as HTMLDivElement
    const ttsPreviewBtn = byId("tts-preview") as HTMLButtonElement
    const ttsPreviewErr = byId("tts-preview-err") as HTMLDivElement

    trProvider.value = config.translator.provider
    trUrl.value = config.translator.baseURL
    trKey.value = config.translator.apiKey
    trModel.value = config.translator.model
    trLang.value = config.targetLang
    trMode.value = config.displayMode
    selEnabled.checked = config.selectionToolbarEnabled
    ttsProvider.value = config.tts.provider
    ttsUrl.value = config.tts.baseURL
    ttsKey.value = config.tts.apiKey
    ttsModel.value = config.tts.model
    ttsVoice.value = config.tts.voice

    const syncVisibility = (fillDefaults: boolean) => {
      trLlmFields.classList.toggle("hidden", trProvider.value !== "openai")
      const provider = ttsProvider.value as UserscriptTTSProvider
      ttsCustomFields.classList.toggle("hidden", provider === "browser")
      if (provider === "browser") return

      const defaults = TTS_PROVIDER_DEFAULTS[provider]
      ttsUrl.placeholder = defaults.baseURL
      ttsModel.placeholder = defaults.model
      ttsVoice.placeholder = defaults.voice
      if (fillDefaults) {
        if (!ttsUrl.value.trim()) ttsUrl.value = defaults.baseURL
        if (!ttsModel.value.trim()) ttsModel.value = defaults.model
        if (!ttsVoice.value.trim()) ttsVoice.value = defaults.voice
      }

      ttsModelWrap.classList.toggle("hidden", provider === "grok")
      ttsFetchBtn.classList.toggle("hidden", provider !== "grok")
      ttsModelList.innerHTML = TTS_RECOMMENDED_MODELS[provider]
        .map((m) => `<option value="${m}"></option>`)
        .join("")
      ttsVoiceList.innerHTML = TTS_PRESET_VOICES[provider]
        .map((v) => `<option value="${v}"></option>`)
        .join("")
    }

    trProvider.onchange = () => syncVisibility(false)
    ttsProvider.onchange = () => {
      ttsVoiceErr.style.display = "none"
      ttsPreviewErr.style.display = "none"
      ttsVoiceHint.textContent = ""
      syncVisibility(true)
    }
    syncVisibility(false)

    const collectDraft = (): UserscriptConfig => ({
      targetLang: trLang.value,
      displayMode: trMode.value as UserscriptConfig["displayMode"],
      selectionToolbarEnabled: selEnabled.checked,
      translator: {
        provider: trProvider.value as UserscriptConfig["translator"]["provider"],
        baseURL: trUrl.value.trim().replace(/\/+$/, ""),
        apiKey: trKey.value,
        model: trModel.value.trim(),
      },
      tts: {
        provider: ttsProvider.value as UserscriptTTSProvider,
        baseURL: ttsUrl.value.trim().replace(/\/+$/, ""),
        apiKey: ttsKey.value,
        model: ttsModel.value.trim(),
        voice: ttsVoice.value.trim(),
      },
    })

    ttsFetchBtn.onclick = async () => {
      ttsVoiceErr.style.display = "none"
      ttsVoiceHint.textContent = "获取中…"
      const res = await this.tts.listVoices(collectDraft())
      if (!res.ok) {
        ttsVoiceHint.textContent = ""
        ttsVoiceErr.textContent = res.error.message
        ttsVoiceErr.style.display = "block"
        return
      }
      ttsVoiceList.innerHTML = res.voices
        .map((v) => `<option value="${v.id}">${v.name}</option>`)
        .join("")
      ttsVoiceHint.textContent = `已获取 ${res.voices.length} 个音色`
    }

    ttsPreviewBtn.onclick = async () => {
      ttsPreviewErr.style.display = "none"
      ttsPreviewBtn.disabled = true
      try {
        await this.tts.play("Hello from Read Frog Lite TTS preview.", collectDraft())
      } catch (error) {
        ttsPreviewErr.textContent = error instanceof Error ? error.message : String(error)
        ttsPreviewErr.style.display = "block"
      } finally {
        ttsPreviewBtn.disabled = false
      }
    }

    ;(byId("btn-cancel") as HTMLButtonElement).onclick = () => this.close()
    ;(byId("btn-save") as HTMLButtonElement).onclick = () => {
      this.onSave(collectDraft())
      this.close()
    }

    backdrop.append(card)
    shadow.append(style, backdrop)
    document.body.append(host)
    this.host = host
  }

  close() {
    this.tts.stop()
    this.host?.remove()
    this.host = null
  }
}
