import type {
  UserscriptConfig,
  UserscriptCustomAction,
  UserscriptDisplayMode,
  UserscriptTranslationStyle,
  UserscriptTranslatorProvider,
  UserscriptTTSProvider,
} from "./platform/storage"
import type { UserscriptTranslator } from "./translator"
import type { UserscriptTTS } from "./tts"
import type { CustomTTSVoiceOption } from "@/types/tts-synthesize"
import {
  TTS_PRESET_VOICES,
  TTS_PROVIDER_DEFAULTS,
  TTS_RECOMMENDED_MODELS,
} from "@/types/config/tts-providers"
import {
  exportUserscriptConfigJson,
  importUserscriptConfigJson,
  TRANSLATOR_PROVIDER_DEFAULTS,
} from "./platform/storage"

type SettingsTab = "translate" | "tts" | "features" | "sites"

function formatVoiceLang(lang?: string): string {
  const trimmed = lang?.trim()
  if (!trimmed) return "—"
  if (trimmed.toLowerCase() === "multilingual") return "多语言"
  return trimmed
}

function parseLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim().toLowerCase())
    .filter(Boolean)
}

export class UserscriptSettingsPanel {
  private host: HTMLDivElement | null = null
  private voiceOverlay: HTMLDivElement | null = null

  constructor(
    private readonly translator: UserscriptTranslator,
    private readonly tts: UserscriptTTS,
    private readonly getConfig: () => UserscriptConfig,
    private readonly onSave: (next: UserscriptConfig) => void,
  ) {}

  open(initialTab: SettingsTab = "translate") {
    this.close()
    const config = structuredClone(this.getConfig())
    let customActions: UserscriptCustomAction[] = structuredClone(config.customActions)
    let fetchedVoices: CustomTTSVoiceOption[] = []

    const host = document.createElement("div")
    host.id = "rf-us-root"
    host.style.cssText = "position:fixed;inset:0;z-index:2147483647;"
    const shadow = host.attachShadow({ mode: "open" })

    const style = document.createElement("style")
    style.textContent = `
      .backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.58);
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      .card {
        width: min(640px, calc(100vw - 24px));
        max-height: calc(100vh - 36px);
        display: flex;
        flex-direction: column;
        background: #18181b;
        color: #f4f4f5;
        border: 1px solid #3f3f46;
        border-radius: 12px;
        overflow: hidden;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55);
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 18px;
        border-bottom: 1px solid #27272a;
      }
      .header h2 { margin: 0; font-size: 16px; }
      .tabs {
        display: flex;
        gap: 4px;
        padding: 8px 18px;
        border-bottom: 1px solid #27272a;
        overflow-x: auto;
      }
      .tab {
        border: 1px solid transparent;
        background: transparent;
        color: #a1a1aa;
        padding: 6px 12px;
        border-radius: 6px;
        font-size: 13px;
        cursor: pointer;
        white-space: nowrap;
      }
      .tab.active {
        background: #27272a;
        border-color: #3f3f46;
        color: #fff;
      }
      .body {
        flex: 1;
        overflow-y: auto;
        padding: 16px 18px;
      }
      .pane { display: none; }
      .pane.active { display: block; }
      label { display: block; font-size: 12px; color: #d4d4d8; margin: 10px 0 4px; }
      input, select, textarea {
        width: 100%;
        box-sizing: border-box;
        padding: 7px 10px;
        border-radius: 6px;
        border: 1px solid #3f3f46;
        background: #09090b;
        color: #f4f4f5;
        font-size: 13px;
        font-family: inherit;
      }
      textarea { min-height: 76px; resize: vertical; }
      .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
      .row { display: flex; gap: 8px; align-items: center; }
      .row input { flex: 1; }
      .check { display: flex; align-items: center; gap: 8px; margin-top: 10px; font-size: 13px; }
      .check input { width: auto; }
      .footer {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        padding: 12px 18px;
        border-top: 1px solid #27272a;
        background: #141416;
      }
      button {
        padding: 6px 12px;
        border-radius: 6px;
        border: 1px solid #3f3f46;
        background: #27272a;
        color: #f4f4f5;
        font-size: 12px;
        cursor: pointer;
        white-space: nowrap;
      }
      button:hover { background: #3f3f46; }
      button.primary { background: #16a34a; border-color: #16a34a; color: #fff; }
      button.danger { background: rgba(220, 38, 38, 0.2); border-color: #991b1b; color: #fca5a5; }
      .err {
        margin-top: 6px;
        padding: 7px 9px;
        border-radius: 6px;
        background: rgba(220, 38, 38, 0.16);
        color: #fca5a5;
        font-size: 12px;
        white-space: pre-wrap;
        word-break: break-all;
        display: none;
      }
      .ok {
        margin-top: 6px;
        padding: 6px 9px;
        border-radius: 6px;
        background: rgba(22, 163, 74, 0.18);
        color: #86efac;
        font-size: 12px;
        display: none;
      }
      .hint { font-size: 11px; color: #a1a1aa; margin-top: 4px; }
      .hidden { display: none !important; }
      .action-card {
        border: 1px solid #27272a;
        border-radius: 8px;
        padding: 10px;
        margin-top: 8px;
        background: #121215;
      }
      .action-head { display: flex; gap: 8px; align-items: center; }
      .action-head input[type="checkbox"] { width: auto; }
      .voice-modal {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.65);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 10;
      }
      .voice-card {
        width: min(620px, calc(100vw - 32px));
        max-height: 82vh;
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 16px;
        border-radius: 12px;
        background: #18181b;
        border: 1px solid #3f3f46;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6);
      }
      .voice-list {
        flex: 1;
        min-height: 180px;
        overflow-y: auto;
        border: 1px solid #27272a;
        border-radius: 8px;
      }
      table { width: 100%; border-collapse: collapse; font-size: 12px; }
      th {
        position: sticky;
        top: 0;
        text-align: left;
        padding: 8px 10px;
        background: #27272a;
        color: #d4d4d8;
        font-weight: 500;
      }
      td { padding: 8px 10px; border-top: 1px solid #27272a; vertical-align: middle; }
      tr.selected { background: rgba(22, 163, 74, 0.1); }
      .badge {
        display: inline-block;
        padding: 2px 7px;
        border-radius: 999px;
        background: #27272a;
        color: #e4e4e7;
        font-size: 11px;
      }
      .mono { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; color: #a1a1aa; }
      @media (max-width: 520px) {
        .grid2 { grid-template-columns: 1fr; }
      }
    `

    const backdrop = document.createElement("div")
    backdrop.className = "backdrop"
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) this.close()
    })

    const card = document.createElement("div")
    card.className = "card"
    card.innerHTML = `
      <div class="header">
        <h2>Read Frog Lite 设置</h2>
        <button id="btn-close-x" type="button">关闭</button>
      </div>
      <div class="tabs">
        <button type="button" class="tab" data-tab="translate">翻译设置</button>
        <button type="button" class="tab" data-tab="tts">语音 TTS</button>
        <button type="button" class="tab" data-tab="features">划词与字幕</button>
        <button type="button" class="tab" data-tab="sites">站点与导入导出</button>
      </div>
      <div class="body">
        <div class="pane" data-pane="translate">
          <label>翻译引擎</label>
          <select id="tr-provider">
            <option value="google">Google 免费翻译（支持合批）</option>
            <option value="deepl">DeepL（原生批量）</option>
            <option value="openai">OpenAI 兼容 LLM（翻译 + 对话）</option>
            <option value="gemini">Google Gemini（翻译 + 对话）</option>
            <option value="claude">Anthropic Claude（翻译 + 对话）</option>
          </select>
          <div id="tr-api-fields">
            <label>Base URL（不要包含接口路径或末尾斜杠）</label>
            <input id="tr-url" type="url" />
            <label>API Key</label>
            <input id="tr-key" type="password" />
            <div id="tr-model-wrap">
              <label>Model</label>
              <input id="tr-model" type="text" />
            </div>
            <label>自定义翻译 Prompt（可选）</label>
            <textarea id="tr-prompt" placeholder="例如：保持技术术语原文不翻，语气简洁专业"></textarea>
          </div>
          <div class="grid2">
            <div>
              <label>目标语言</label>
              <select id="tr-lang">
                <option value="zh-CN">简体中文 (zh-CN)</option>
                <option value="zh-TW">繁體中文 (zh-TW)</option>
                <option value="en">English (en)</option>
                <option value="ja">日本語 (ja)</option>
                <option value="ko">한국어 (ko)</option>
              </select>
            </div>
            <div>
              <label>显示模式</label>
              <select id="tr-mode">
                <option value="bilingual">双语对照</option>
                <option value="translationOnly">仅译文</option>
              </select>
            </div>
          </div>
          <div class="grid2">
            <div>
              <label>译文样式</label>
              <select id="tr-style">
                <option value="border">左侧绿线</option>
                <option value="underline">波浪下划线</option>
                <option value="dimmed">柔和弱化</option>
                <option value="highlight">浅色高亮</option>
                <option value="plain">纯文本</option>
              </select>
            </div>
            <div>
              <label>并发数 (1-16)</label>
              <input id="tr-concurrency" type="number" min="1" max="16" />
            </div>
          </div>
          <label>单批最大字符数 (300-6000)</label>
          <input id="tr-batch-chars" type="number" min="300" max="6000" />
          <label class="check"><input id="tr-skip-same" type="checkbox" /> 跳过已是目标语言的段落（大幅提速）</label>
          <div class="row" style="margin-top:12px;">
            <button id="btn-clear-cache" type="button">清空 L1/L2 翻译缓存</button>
            <span id="cache-hint" class="hint" style="margin-top:0;"></span>
          </div>
        </div>

        <div class="pane" data-pane="tts">
          <label>协议类型</label>
          <select id="tts-provider">
            <option value="browser">浏览器内置语音</option>
            <option value="gemini">Google Gemini</option>
            <option value="grok">xAI Grok</option>
            <option value="openai">OpenAI 兼容</option>
          </select>
          <label>语速微调 (-50% ~ +100%)</label>
          <input id="tts-rate" type="number" min="-50" max="100" />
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
            <label>音色 ID</label>
            <div class="row">
              <input id="tts-voice" list="tts-voice-list" />
              <button id="tts-fetch-voices" type="button">获取音色列表</button>
            </div>
            <datalist id="tts-voice-list"></datalist>
            <div id="tts-voice-hint" class="hint"></div>
            <div class="row" style="margin-top:10px;">
              <button id="tts-preview" type="button">试听当前音色</button>
              <button id="tts-stop" type="button">停止</button>
            </div>
            <div id="tts-preview-err" class="err"></div>
          </div>
        </div>

        <div class="pane" data-pane="features">
          <label class="check"><input id="feat-selection" type="checkbox" /> 启用划词工具栏</label>
          <label class="check"><input id="feat-ball" type="checkbox" /> 启用页边悬浮球</label>
          <label class="check"><input id="feat-sub-enabled" type="checkbox" /> 启用 YouTube / Bilibili 双语字幕</label>
          <div class="grid2">
            <div>
              <label>字幕显示模式</label>
              <select id="feat-sub-mode">
                <option value="bilingual">双语对照</option>
                <option value="translationOnly">仅译文</option>
              </select>
            </div>
            <div>
              <label>字幕字号 (px)</label>
              <input id="feat-sub-size" type="number" min="12" max="42" />
            </div>
          </div>
          <div class="row" style="margin-top:14px; justify-content:space-between;">
            <strong style="font-size:13px;">划词自定义 AI 指令</strong>
            <button id="btn-add-action" type="button">+ 新增指令</button>
          </div>
          <div class="hint">使用 {{text}} 表示当前选中文本（流式输出需翻译引擎选择 OpenAI / Gemini / Claude）。</div>
          <div id="actions-list"></div>
        </div>

        <div class="pane" data-pane="sites">
          <div class="row" style="justify-content:space-between; margin-top:4px;">
            <label style="margin:0;">自动翻译域名（每行一个，支持 *.example.com）</label>
            <button id="btn-add-auto-host" type="button">加入当前域名</button>
          </div>
          <textarea id="site-auto" placeholder="news.ycombinator.com&#10;*.medium.com"></textarea>

          <div class="row" style="justify-content:space-between; margin-top:12px;">
            <label style="margin:0;">黑名单域名（跳过自动翻译）</label>
            <button id="btn-add-black-host" type="button">加入当前域名</button>
          </div>
          <textarea id="site-black" placeholder="localhost"></textarea>

          <label style="margin-top:14px;">配置导入 / 导出（JSON）</label>
          <div class="row">
            <button id="btn-export" type="button">导出 JSON 文件</button>
            <button id="btn-import" type="button">从下方 JSON 导入</button>
          </div>
          <textarea id="cfg-json" placeholder="点击「导出 JSON 文件」或粘贴 JSON 配置后点击导入…"></textarea>
          <div id="cfg-ok" class="ok"></div>
          <div id="cfg-err" class="err"></div>
        </div>
      </div>
      <div class="footer">
        <button id="btn-cancel" type="button">取消</button>
        <button id="btn-save" class="primary" type="button">保存设置</button>
      </div>
    `

    const byId = (id: string) => card.querySelector(`#${id}`)!

    // Tabs
    const tabButtons = [...card.querySelectorAll<HTMLButtonElement>(".tab")]
    const panes = [...card.querySelectorAll<HTMLDivElement>(".pane")]
    const setTab = (tab: SettingsTab) => {
      for (const btn of tabButtons) btn.classList.toggle("active", btn.dataset.tab === tab)
      for (const pane of panes) pane.classList.toggle("active", pane.dataset.pane === tab)
    }
    for (const btn of tabButtons) {
      btn.onclick = () => setTab(btn.dataset.tab as SettingsTab)
    }
    setTab(initialTab)

    // Translator fields
    const trProvider = byId("tr-provider") as HTMLSelectElement
    const trApiFields = byId("tr-api-fields") as HTMLDivElement
    const trModelWrap = byId("tr-model-wrap") as HTMLDivElement
    const trUrl = byId("tr-url") as HTMLInputElement
    const trKey = byId("tr-key") as HTMLInputElement
    const trModel = byId("tr-model") as HTMLInputElement
    const trPrompt = byId("tr-prompt") as HTMLTextAreaElement
    const trLang = byId("tr-lang") as HTMLSelectElement
    const trMode = byId("tr-mode") as HTMLSelectElement
    const trStyle = byId("tr-style") as HTMLSelectElement
    const trConcurrency = byId("tr-concurrency") as HTMLInputElement
    const trBatchChars = byId("tr-batch-chars") as HTMLInputElement
    const trSkipSame = byId("tr-skip-same") as HTMLInputElement
    const cacheHint = byId("cache-hint") as HTMLSpanElement

    trProvider.value = config.translator.provider
    trUrl.value = config.translator.baseURL
    trKey.value = config.translator.apiKey
    trModel.value = config.translator.model
    trPrompt.value = config.translator.customPrompt
    trLang.value = config.targetLang
    trMode.value = config.displayMode
    trStyle.value = config.translationStyle
    trConcurrency.value = String(config.concurrency)
    trBatchChars.value = String(config.batchMaxChars)
    trSkipSame.checked = config.skipSameLanguage
    cacheHint.textContent = `当前内存命中池：${this.translator.getMemoryCacheCount()} 条`

    // TTS fields
    const ttsProvider = byId("tts-provider") as HTMLSelectElement
    const ttsRate = byId("tts-rate") as HTMLInputElement
    const ttsCustomFields = byId("tts-custom-fields") as HTMLDivElement
    const ttsUrl = byId("tts-url") as HTMLInputElement
    const ttsKey = byId("tts-key") as HTMLInputElement
    const ttsModelWrap = byId("tts-model-wrap") as HTMLDivElement
    const ttsModel = byId("tts-model") as HTMLInputElement
    const ttsModelList = byId("tts-model-list") as HTMLDataListElement
    const ttsVoice = byId("tts-voice") as HTMLInputElement
    const ttsVoiceList = byId("tts-voice-list") as HTMLDataListElement
    const ttsVoiceHint = byId("tts-voice-hint") as HTMLDivElement
    const ttsPreviewErr = byId("tts-preview-err") as HTMLDivElement

    ttsProvider.value = config.tts.provider
    ttsRate.value = String(config.tts.rate)
    ttsUrl.value = config.tts.baseURL
    ttsKey.value = config.tts.apiKey
    ttsModel.value = config.tts.model
    ttsVoice.value = config.tts.voice

    // Features fields
    const featSelection = byId("feat-selection") as HTMLInputElement
    const featBall = byId("feat-ball") as HTMLInputElement
    const featSubEnabled = byId("feat-sub-enabled") as HTMLInputElement
    const featSubMode = byId("feat-sub-mode") as HTMLSelectElement
    const featSubSize = byId("feat-sub-size") as HTMLInputElement
    const actionsList = byId("actions-list") as HTMLDivElement

    featSelection.checked = config.selectionToolbarEnabled
    featBall.checked = config.floatingBallEnabled
    featSubEnabled.checked = config.subtitles.enabled
    featSubMode.value = config.subtitles.displayMode
    featSubSize.value = String(config.subtitles.fontSize)

    // Sites fields
    const siteAuto = byId("site-auto") as HTMLTextAreaElement
    const siteBlack = byId("site-black") as HTMLTextAreaElement
    const cfgJson = byId("cfg-json") as HTMLTextAreaElement
    const cfgOk = byId("cfg-ok") as HTMLDivElement
    const cfgErr = byId("cfg-err") as HTMLDivElement
    siteAuto.value = config.autoTranslateSites.join("\n")
    siteBlack.value = config.blacklistSites.join("\n")

    const renderActions = () => {
      actionsList.textContent = ""
      customActions.forEach((action, index) => {
        const box = document.createElement("div")
        box.className = "action-card"
        const head = document.createElement("div")
        head.className = "action-head"

        const check = document.createElement("input")
        check.type = "checkbox"
        check.checked = action.enabled
        check.onchange = () => {
          action.enabled = check.checked
        }

        const nameInput = document.createElement("input")
        nameInput.type = "text"
        nameInput.placeholder = "指令名称"
        nameInput.value = action.name
        nameInput.oninput = () => {
          action.name = nameInput.value
        }

        const delBtn = document.createElement("button")
        delBtn.type = "button"
        delBtn.className = "danger"
        delBtn.textContent = "删除"
        delBtn.onclick = () => {
          customActions.splice(index, 1)
          renderActions()
        }

        head.append(check, nameInput, delBtn)

        const promptInput = document.createElement("textarea")
        promptInput.style.marginTop = "6px"
        promptInput.placeholder = "Prompt 模板，用 {{text}} 代表选中文本"
        promptInput.value = action.prompt
        promptInput.oninput = () => {
          action.prompt = promptInput.value
        }

        box.append(head, promptInput)
        actionsList.append(box)
      })
    }
    renderActions()

    ;(byId("btn-add-action") as HTMLButtonElement).onclick = () => {
      customActions.push({
        id: `custom-${Date.now()}`,
        name: "新指令",
        prompt: "请用简洁中文分析以下内容：\n\n{{text}}",
        enabled: true,
      })
      renderActions()
    }

    const syncVisibility = (fillTrDefaults: boolean, fillTtsDefaults: boolean) => {
      const trType = trProvider.value as UserscriptTranslatorProvider
      trApiFields.classList.toggle("hidden", trType === "google")
      trModelWrap.classList.toggle("hidden", trType === "google" || trType === "deepl")
      const trDefaults = TRANSLATOR_PROVIDER_DEFAULTS[trType]
      trUrl.placeholder = trDefaults.baseURL
      trModel.placeholder = trDefaults.model
      if (fillTrDefaults && trType !== "google") {
        trUrl.value = trDefaults.baseURL
        if (trDefaults.model) trModel.value = trDefaults.model
      }

      const ttsType = ttsProvider.value as UserscriptTTSProvider
      ttsCustomFields.classList.toggle("hidden", ttsType === "browser")
      if (ttsType === "browser") return

      const ttsDefaults = TTS_PROVIDER_DEFAULTS[ttsType]
      ttsUrl.placeholder = ttsDefaults.baseURL
      ttsModel.placeholder = ttsDefaults.model
      ttsVoice.placeholder = ttsDefaults.voice
      if (fillTtsDefaults) {
        ttsUrl.value = ttsDefaults.baseURL
        ttsModel.value = ttsDefaults.model
        ttsVoice.value = ttsDefaults.voice
      }

      ttsModelWrap.classList.toggle("hidden", ttsType === "grok")
      ttsModelList.textContent = ""
      for (const m of TTS_RECOMMENDED_MODELS[ttsType]) {
        const opt = document.createElement("option")
        opt.value = m
        ttsModelList.append(opt)
      }
      ttsVoiceList.textContent = ""
      for (const v of TTS_PRESET_VOICES[ttsType]) {
        const opt = document.createElement("option")
        opt.value = v
        ttsVoiceList.append(opt)
      }
    }

    trProvider.onchange = () => syncVisibility(true, false)
    ttsProvider.onchange = () => {
      fetchedVoices = []
      ttsVoiceHint.textContent = ""
      ttsPreviewErr.style.display = "none"
      syncVisibility(false, true)
    }
    syncVisibility(false, false)

    const collectDraft = (): UserscriptConfig => ({
      targetLang: trLang.value,
      displayMode: trMode.value as UserscriptDisplayMode,
      translationStyle: trStyle.value as UserscriptTranslationStyle,
      selectionToolbarEnabled: featSelection.checked,
      floatingBallEnabled: featBall.checked,
      skipSameLanguage: trSkipSame.checked,
      concurrency: Number(trConcurrency.value) || 6,
      batchMaxChars: Number(trBatchChars.value) || 2200,
      autoTranslateSites: parseLines(siteAuto.value),
      blacklistSites: parseLines(siteBlack.value),
      translator: {
        provider: trProvider.value as UserscriptTranslatorProvider,
        baseURL: trUrl.value.trim().replace(/\/+$/, ""),
        apiKey: trKey.value,
        model: trModel.value.trim(),
        customPrompt: trPrompt.value,
      },
      customActions: structuredClone(customActions),
      subtitles: {
        enabled: featSubEnabled.checked,
        displayMode: featSubMode.value as UserscriptDisplayMode,
        fontSize: Number(featSubSize.value) || 20,
      },
      tts: {
        provider: ttsProvider.value as UserscriptTTSProvider,
        baseURL: ttsUrl.value.trim().replace(/\/+$/, ""),
        apiKey: ttsKey.value,
        model: ttsModel.value.trim(),
        voice: ttsVoice.value.trim(),
        rate: Number(ttsRate.value) || 0,
      },
    })

    const openVoicePicker = () => {
      this.closeVoicePicker()
      const overlay = document.createElement("div")
      overlay.className = "voice-modal"
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) this.closeVoicePicker()
      })

      const vCard = document.createElement("div")
      vCard.className = "voice-card"

      const head = document.createElement("div")
      head.className = "row"
      head.style.justifyContent = "space-between"
      const title = document.createElement("strong")
      title.textContent = "音色列表"
      const closeBtn = document.createElement("button")
      closeBtn.type = "button"
      closeBtn.textContent = "关闭"
      closeBtn.onclick = () => this.closeVoicePicker()
      head.append(title, closeBtn)

      const toolbar = document.createElement("div")
      toolbar.className = "row"
      const searchInput = document.createElement("input")
      searchInput.type = "search"
      searchInput.placeholder = "搜索音色名称、ID 或语言…"
      const refreshBtn = document.createElement("button")
      refreshBtn.type = "button"
      refreshBtn.textContent = "刷新"
      toolbar.append(searchInput, refreshBtn)

      const errBox = document.createElement("div")
      errBox.className = "err"
      const listWrap = document.createElement("div")
      listWrap.className = "voice-list"

      let previewingId: string | null = null
      let previewRunId = 0

      const renderTable = () => {
        listWrap.textContent = ""
        const query = searchInput.value.trim().toLowerCase()
        const filtered = fetchedVoices.filter((v) => {
          if (!query) return true
          return (
            v.name.toLowerCase().includes(query) ||
            v.id.toLowerCase().includes(query) ||
            (v.language ?? "").toLowerCase().includes(query)
          )
        })
        if (filtered.length === 0) {
          const empty = document.createElement("div")
          empty.style.cssText = "padding:32px;text-align:center;color:#a1a1aa;font-size:13px;"
          empty.textContent = "未找到可用音色"
          listWrap.append(empty)
          return
        }

        const table = document.createElement("table")
        const thead = document.createElement("thead")
        const headerRow = document.createElement("tr")
        for (const label of ["音色名称", "语言", "试听", "选择"]) {
          const th = document.createElement("th")
          th.textContent = label
          headerRow.append(th)
        }
        thead.append(headerRow)

        const tbody = document.createElement("tbody")
        const currentSelected = ttsVoice.value.trim()

        for (const voice of filtered) {
          const tr = document.createElement("tr")
          const isSelected = currentSelected === voice.id
          if (isSelected) tr.className = "selected"

          const nameTd = document.createElement("td")
          const nameDiv = document.createElement("div")
          nameDiv.textContent = voice.name
          nameTd.append(nameDiv)
          if (voice.id.toLowerCase() !== voice.name.toLowerCase()) {
            const idDiv = document.createElement("div")
            idDiv.className = "mono"
            idDiv.textContent = voice.id
            nameTd.append(idDiv)
          }

          const langTd = document.createElement("td")
          const badge = document.createElement("span")
          badge.className = "badge"
          badge.textContent = formatVoiceLang(voice.language)
          langTd.append(badge)

          const previewTd = document.createElement("td")
          const previewBtn = document.createElement("button")
          previewBtn.type = "button"
          previewBtn.textContent = previewingId === voice.id ? "停止" : "试听"
          previewBtn.onclick = async () => {
            errBox.style.display = "none"
            if (previewingId === voice.id) {
              previewRunId++
              this.tts.stop()
              previewingId = null
              renderTable()
              return
            }
            const runId = ++previewRunId
            previewingId = voice.id
            renderTable()
            try {
              await this.tts.play("你好，这是陪读蛙的自定义语音测试。", collectDraft(), {
                forcedVoice: voice.id,
              })
            } catch (error) {
              if (runId === previewRunId) {
                errBox.textContent = error instanceof Error ? error.message : String(error)
                errBox.style.display = "block"
              }
            } finally {
              if (runId === previewRunId) {
                previewingId = null
                renderTable()
              }
            }
          }
          previewTd.append(previewBtn)

          const selectTd = document.createElement("td")
          const selectBtn = document.createElement("button")
          selectBtn.type = "button"
          selectBtn.className = isSelected ? "" : "primary"
          selectBtn.textContent = isSelected ? "已选择" : "选择"
          selectBtn.onclick = () => {
            ttsVoice.value = voice.id
            this.closeVoicePicker()
          }
          selectTd.append(selectBtn)

          tr.append(nameTd, langTd, previewTd, selectTd)
          tbody.append(tr)
        }

        table.append(thead, tbody)
        listWrap.append(table)
      }

      const fetchList = async () => {
        errBox.style.display = "none"
        refreshBtn.disabled = true
        listWrap.textContent = ""
        const loading = document.createElement("div")
        loading.style.cssText = "padding:32px;text-align:center;color:#a1a1aa;font-size:13px;"
        loading.textContent = "获取音色列表中…"
        listWrap.append(loading)

        const res = await this.tts.listVoices(collectDraft())
        refreshBtn.disabled = false
        if (!res.ok) {
          errBox.textContent = res.error.message
          errBox.style.display = "block"
          listWrap.textContent = ""
          return
        }
        fetchedVoices = res.voices
        ttsVoiceHint.textContent = `已获取 ${res.voices.length} 个音色`
        title.textContent = `音色列表（${res.voices.length}）`
        renderTable()
      }

      searchInput.oninput = () => renderTable()
      refreshBtn.onclick = () => void fetchList()

      vCard.append(head, toolbar, errBox, listWrap)
      overlay.append(vCard)
      shadow.append(overlay)
      this.voiceOverlay = overlay

      if (fetchedVoices.length > 0) {
        title.textContent = `音色列表（${fetchedVoices.length}）`
        renderTable()
      } else {
        void fetchList()
      }
    }

    ;(byId("tts-fetch-voices") as HTMLButtonElement).onclick = () => openVoicePicker()
    ;(byId("tts-preview") as HTMLButtonElement).onclick = async () => {
      ttsPreviewErr.style.display = "none"
      try {
        await this.tts.play("Hello from Read Frog Lite TTS preview.", collectDraft())
      } catch (error) {
        ttsPreviewErr.textContent = error instanceof Error ? error.message : String(error)
        ttsPreviewErr.style.display = "block"
      }
    }
    ;(byId("tts-stop") as HTMLButtonElement).onclick = () => this.tts.stop()

    ;(byId("btn-clear-cache") as HTMLButtonElement).onclick = async () => {
      await this.translator.clearCache()
      cacheHint.textContent = "缓存已清空（L1 + L2）"
    }

    const addHost = (textarea: HTMLTextAreaElement) => {
      const hostName = location.hostname.toLowerCase()
      const lines = parseLines(textarea.value)
      if (!lines.includes(hostName)) {
        lines.push(hostName)
        textarea.value = lines.join("\n")
      }
    }
    ;(byId("btn-add-auto-host") as HTMLButtonElement).onclick = () => addHost(siteAuto)
    ;(byId("btn-add-black-host") as HTMLButtonElement).onclick = () => addHost(siteBlack)

    ;(byId("btn-export") as HTMLButtonElement).onclick = () => {
      cfgErr.style.display = "none"
      const json = exportUserscriptConfigJson(collectDraft())
      cfgJson.value = json
      const blob = new Blob([json], { type: "application/json;charset=utf-8" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = "read-frog-lite-userscript-config.json"
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      cfgOk.textContent = "配置已导出"
      cfgOk.style.display = "block"
    }
    ;(byId("btn-import") as HTMLButtonElement).onclick = () => {
      cfgOk.style.display = "none"
      cfgErr.style.display = "none"
      try {
        const imported = importUserscriptConfigJson(cfgJson.value)
        this.onSave(imported)
        cfgOk.textContent = "导入成功并已保存，重新打开设置可查看最新值"
        cfgOk.style.display = "block"
      } catch (error) {
        cfgErr.textContent = error instanceof Error ? error.message : String(error)
        cfgErr.style.display = "block"
      }
    }

    ;(byId("btn-close-x") as HTMLButtonElement).onclick = () => this.close()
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

  private closeVoicePicker() {
    this.tts.stop()
    this.voiceOverlay?.remove()
    this.voiceOverlay = null
  }

  close() {
    this.closeVoicePicker()
    this.host?.remove()
    this.host = null
  }
}
