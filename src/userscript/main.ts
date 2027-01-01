import { UserscriptChatDrawer } from "./chat-drawer"
import { UserscriptFloatingBall } from "./floating-ball"
import { UserscriptPageTranslator } from "./page-translator"
import {
  loadUserscriptConfig,
  matchesSiteRule,
  saveUserscriptConfig,
  subscribeUserscriptConfig,
} from "./platform/storage"
import { UserscriptSelectionPopover } from "./selection-popover"
import { UserscriptSettingsPanel } from "./settings-panel"
import { UserscriptSubtitleController } from "./subtitles"
import { UserscriptTranslator } from "./translator"
import { UserscriptTTS } from "./tts"

function onDomReady(fn: () => void) {
  if (document.body) {
    fn()
    return
  }
  document.addEventListener("DOMContentLoaded", fn, { once: true })
}

function bootstrap() {
  let config = loadUserscriptConfig()
  const translator = new UserscriptTranslator()
  const tts = new UserscriptTTS()
  const pageTranslator = new UserscriptPageTranslator(translator, () => config)

  const subtitles = new UserscriptSubtitleController(
    translator,
    () => config,
    (enabled) => {
      config = saveUserscriptConfig({
        ...config,
        subtitles: { ...config.subtitles, enabled },
      })
    },
  )

  // Install subtitle fetch/XHR interceptor immediately at document-start.
  subtitles.installInterceptor()

  onDomReady(() => {
    const chatDrawer = new UserscriptChatDrawer(translator, tts, () => config)
    const popover = new UserscriptSelectionPopover(
      translator,
      tts,
      () => config,
      (text) => chatDrawer.open(text),
    )

    let floatingBall: UserscriptFloatingBall | null = null
    const applyConfig = (next: typeof config, clearTranslatorCache: boolean) => {
      const prev = config
      config = next
      if (clearTranslatorCache) {
        void translator.clearCache()
      }
      popover.syncConfig()
      floatingBall?.syncConfig()
      if (
        pageTranslator.isActive &&
        (prev.displayMode !== next.displayMode ||
          prev.translationStyle !== next.translationStyle ||
          prev.targetLang !== next.targetLang ||
          prev.translator.provider !== next.translator.provider)
      ) {
        pageTranslator.restart()
      }
    }

    const settings = new UserscriptSettingsPanel(
      translator,
      tts,
      () => config,
      (next) => {
        const saved = saveUserscriptConfig(next)
        const translatorChanged =
          saved.translator.provider !== config.translator.provider ||
          saved.translator.baseURL !== config.translator.baseURL ||
          saved.translator.model !== config.translator.model ||
          saved.translator.customPrompt !== config.translator.customPrompt ||
          saved.targetLang !== config.targetLang
        applyConfig(saved, translatorChanged)
      },
    )

    floatingBall = new UserscriptFloatingBall({
      getConfig: () => config,
      onToggleTranslate: () => pageTranslator.toggle(),
      onToggleDisplayMode: () => {
        const nextMode = config.displayMode === "bilingual" ? "translationOnly" : "bilingual"
        applyConfig(saveUserscriptConfig({ ...config, displayMode: nextMode }), false)
      },
      onOpenChat: () => chatDrawer.toggle(),
      onOpenSettings: () => settings.open(),
      onToggleSubtitles: () => subtitles.toggle(),
      onExportSrt: () => subtitles.exportSrt(),
      hasSubtitles: () => subtitles.hasCues(),
    })

    pageTranslator.onStatusChange((status) => floatingBall?.updateStatus(status))
    subtitles.onChange(() => floatingBall?.syncConfig())

    chatDrawer.mount()
    popover.mount()
    floatingBall.mount()
    subtitles.mount()

    subscribeUserscriptConfig((remoteConfig) => {
      applyConfig(remoteConfig, false)
    })

    if (typeof GM_registerMenuCommand === "function") {
      GM_registerMenuCommand("翻译 / 恢复当前页面 (Alt+T)", () => {
        pageTranslator.toggle()
      })
      GM_registerMenuCommand("打开 AI 网页对话 (Alt+C)", () => {
        chatDrawer.toggle()
      })
      GM_registerMenuCommand("打开陪读蛙设置", () => {
        settings.open()
      })
    }

    document.addEventListener("keydown", (event) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return
      const key = event.key.toLowerCase()
      if (key === "t") {
        event.preventDefault()
        pageTranslator.toggle()
      } else if (key === "c") {
        event.preventDefault()
        chatDrawer.toggle()
      }
    })

    const hostname = location.hostname
    if (
      matchesSiteRule(hostname, config.autoTranslateSites) &&
      !matchesSiteRule(hostname, config.blacklistSites)
    ) {
      pageTranslator.start()
    }
  })
}

bootstrap()
