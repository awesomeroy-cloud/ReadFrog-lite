import TranslateButton from "./translate-button"
import TranslationModeSelector from "./translation-mode-selector"

export function TranslateControls() {
  return (
    <div className="flex w-full items-center gap-2">
      <TranslationModeSelector />
      <TranslateButton className="min-w-0 flex-1" />
    </div>
  )
}
