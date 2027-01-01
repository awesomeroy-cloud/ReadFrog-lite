import { PageTranslationManager } from "@/entrypoints/content-runtime/host/translation-control/page-translation"
import { ensurePresetStyles } from "@/utils/host/translate/ui/style-injector"
import { UserscriptFloatingBall } from "./floating-ball"
import {
  loadUserscriptConfig,
  matchesSiteRule,
  saveUserscriptConfig,
  subscribeUserscriptConfig,
} from "./platform/storage"
import { UserscriptSelectionPopover } from "./selection-popover"
import { UserscriptSettingsPanel } from "./settings-panel"
import { setActiveUserscriptConfig } from "./shims/config-storage"
import { bindUserscriptMessageBridge } from "./shims/message"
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
  setActiveUserscriptConfig(config)

  const translator = new UserscriptTranslator()
  const tts = new UserscriptTTS()
  let floatingBall: UserscriptFloatingBall | null = null

  bindUserscriptMessageBridge({
    translator,
    getConfig: () => config,
    onStateChange: (enabled) => floatingBall?.setActive(enabled),
  })

  onDomReady(() => {
    ensurePresetStyles(document)

    const manager = new PageTranslationManager({
      root: null,
      rootMargin: "600px",
      threshold: 0.1,
    })

    const popover = new UserscriptSelectionPopover(translator, tts, () => config)

    const toggleTranslation = () => {
      if (manager.isActive) {
        manager.stop({ userInitiated: true })
        floatingBall?.setActive(false)
      } else {
        void manager.start()
        floatingBall?.setActive(true)
      }
    }

    const applyConfig = (next: typeof config, clearCache: boolean) => {
      const prev = config
      config = next
      setActiveUserscriptConfig(next)
      if (clearCache) {
        void translator.clearCache()
      }
      popover.syncConfig()
      floatingBall?.syncConfig()

      if (
        manager.isActive &&
        (prev.displayMode !== next.displayMode ||
          prev.translationStyle !== next.translationStyle ||
          prev.targetLang !== next.targetLang ||
          prev.translator.provider !== next.translator.provider)
      ) {
        manager.stop()
        void manager.start()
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
      onToggleTranslate: toggleTranslation,
      onToggleDisplayMode: () => {
        const nextMode = config.displayMode === "bilingual" ? "translationOnly" : "bilingual"
        applyConfig(saveUserscriptConfig({ ...config, displayMode: nextMode }), false)
      },
      onOpenSettings: () => settings.open(),
    })

    popover.mount()
    floatingBall.mount()

    subscribeUserscriptConfig((remoteConfig) => {
      applyConfig(remoteConfig, false)
    })

    if (typeof GM_registerMenuCommand === "function") {
      GM_registerMenuCommand("翻译 / 恢复当前页面 (Alt+T)", toggleTranslation)
      GM_registerMenuCommand("打开陪读蛙设置", () => settings.open())
    }

    document.addEventListener("keydown", (event) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "t") {
        event.preventDefault()
        toggleTranslation()
      }
    })

    if (
      matchesSiteRule(location.hostname, config.autoTranslateSites) &&
      !matchesSiteRule(location.hostname, config.blacklistSites)
    ) {
      void manager.start()
      floatingBall.setActive(true)
    }
  })
}

bootstrap()
