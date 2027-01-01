import type { TranslationTextFormat } from "@/types/config/translate"
import type { ParagraphDiagnosis } from "@/utils/host/translate/paragraph-diagnosis"
import { SPINNER_CLASS, TRANSLATION_ERROR_CONTAINER_CLASS } from "@/utils/constants/dom-labels"
import { getContainingShadowRoot, getOwnerDocument } from "@/utils/host/dom/node"
import { translateTextForPage } from "@/utils/host/translate/translate-variants"
import { reportPageTranslationRequestFailed } from "@/utils/host/translate/translation-session"
import { ensurePresetStyles } from "@/utils/host/translate/ui/style-injector"
import { isTranslationCancelledError } from "@/utils/request/cancellation"

export const MAX_ANIMATED_SPINNERS = 60

const spinnerAnimations = new WeakMap<HTMLElement, Animation | null>()
let activeSpinnerAnimationCount = 0

export function cancelSpinnerAnimation(spinner: HTMLElement): void {
  if (spinnerAnimations.has(spinner)) {
    const animation = spinnerAnimations.get(spinner)
    spinnerAnimations.delete(spinner)
    if (animation) {
      activeSpinnerAnimationCount = Math.max(0, activeSpinnerAnimationCount - 1)
      animation.cancel()
    }
    return
  }
  spinner.getAnimations?.().forEach((liveAnimation) => liveAnimation.cancel())
}

export function createLightweightSpinner(ownerDoc: Document): HTMLElement {
  const spinner = ownerDoc.createElement("span")
  spinner.className = SPINNER_CLASS
  spinner.style.cssText = `
    display: inline-block !important;
    width: 6px !important;
    height: 6px !important;
    min-width: 6px !important;
    min-height: 6px !important;
    max-width: 6px !important;
    max-height: 6px !important;
    aspect-ratio: 1 / 1 !important;
    margin: 0 4px !important;
    padding: 0 !important;
    vertical-align: middle !important;
    border: 1.5px solid transparent !important;
    border-top: 1.5px solid var(--read-frog-muted-foreground) !important;
    border-radius: 50% !important;
    box-sizing: content-box !important;
    flex-shrink: 0 !important;
    flex-grow: 0 !important;
    align-self: center !important;
  `

  const prefersReducedMotion = ownerDoc.defaultView?.matchMedia
    ? ownerDoc.defaultView.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false
  if (
    !prefersReducedMotion &&
    spinner.animate &&
    activeSpinnerAnimationCount < MAX_ANIMATED_SPINNERS
  ) {
    const animation = spinner.animate(
      [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }],
      { duration: 600, iterations: Infinity, easing: "linear" },
    )
    spinnerAnimations.set(spinner, animation)
    activeSpinnerAnimationCount++
  } else {
    spinner.style.borderTopColor = "var(--read-frog-muted-foreground)"
    spinnerAnimations.set(spinner, null)
  }

  return spinner
}

export function createSpinnerInside(translatedWrapperNode: HTMLElement): HTMLElement {
  const ownerDoc = getOwnerDocument(translatedWrapperNode)
  const root = getContainingShadowRoot(translatedWrapperNode) ?? ownerDoc
  ensurePresetStyles(root)
  const spinner = createLightweightSpinner(ownerDoc)
  translatedWrapperNode.appendChild(spinner)
  return spinner
}

export async function getTranslatedTextAndRemoveSpinner(
  _nodes: ChildNode[],
  textContent: string,
  spinner: HTMLElement,
  translatedWrapperNode: HTMLElement,
  isCurrent: () => boolean = () => true,
  textFormat: TranslationTextFormat = "plain",
  translateRequest: () => Promise<string> = () => translateTextForPage(textContent, textFormat),
  diagnosis?: ParagraphDiagnosis,
): Promise<string | undefined> {
  let translatedText: string | undefined

  try {
    if (!isCurrent()) return undefined
    translatedText = await translateRequest()
    if (!isCurrent()) return undefined
  } catch (error) {
    if (isTranslationCancelledError(error)) return undefined
    if (!isCurrent()) return undefined
    diagnosis?.untranslated("error", { error })
    reportPageTranslationRequestFailed(error)

    const ownerDoc = getOwnerDocument(translatedWrapperNode)
    const badge = ownerDoc.createElement("span")
    badge.className = TRANSLATION_ERROR_CONTAINER_CLASS
    const msg = error instanceof Error ? error.message : String(error)
    badge.title = msg
    badge.textContent = "!"
    badge.style.cssText =
      "display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;margin:0 4px;border-radius:999px;background:rgba(220,38,38,0.14);color:#dc2626;font-size:11px;font-weight:700;cursor:help;vertical-align:middle;"
    translatedWrapperNode.appendChild(badge)
  } finally {
    cancelSpinnerAnimation(spinner)
    spinner.remove()
  }

  return translatedText
}
