import { UserscriptPageTranslator } from "./page-translator"
import { loadUserscriptConfig, saveUserscriptConfig } from "./platform/storage"
import { UserscriptSelectionPopover } from "./selection-popover"
import { UserscriptSettingsPanel } from "./settings-panel"
import { UserscriptTranslator } from "./translator"
import { UserscriptTTS } from "./tts"

function bootstrap() {
  let config = loadUserscriptConfig()
  const translator = new UserscriptTranslator()
  const tts = new UserscriptTTS()
  const pageTranslator = new UserscriptPageTranslator(translator, () => config)
  const popover = new UserscriptSelectionPopover(translator, tts, () => config)
  const settings = new UserscriptSettingsPanel(
    tts,
    () => config,
    (next) => {
      config = saveUserscriptConfig(next)
      translator.clearCache()
    },
  )

  popover.mount()

  if (typeof GM_registerMenuCommand === "function") {
    GM_registerMenuCommand("翻译 / 恢复当前页面 (Alt+T)", () => {
      pageTranslator.toggle()
    })
    GM_registerMenuCommand("打开陪读蛙设置", () => {
      settings.open()
    })
  }

  document.addEventListener("keydown", (event) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "t") {
      event.preventDefault()
      pageTranslator.toggle()
    }
  })
}

bootstrap()
