import type { APICallError } from "ai"
import * as React from "react"
import textSmallCSS from "@/assets/styles/text-small.css?inline"
import themeCSS from "@/assets/styles/theme.css?inline"
import { TranslationError } from "@/components/translation/error"
import { TRANSLATION_ERROR_CONTAINER_CLASS } from "@/utils/constants/dom-labels"
import { createReactShadowHost } from "@/utils/react-shadow-host/create-shadow-host"

/**
 * Lazily loaded ONLY when a translation request fails so the normal happy-path
 * host content script does not statically bundle React / Base UI / Theme CSS.
 */
export function mountTranslationErrorOverlay(
  nodes: ChildNode[],
  error: unknown,
  translatedWrapperNode: HTMLElement,
): void {
  const errorComponent = React.createElement(TranslationError, {
    nodes,
    error: error as APICallError,
  })

  const container = createReactShadowHost(errorComponent, {
    className: TRANSLATION_ERROR_CONTAINER_CLASS,
    position: "inline",
    inheritStyles: false,
    cssContent: [themeCSS, textSmallCSS],
    style: {
      verticalAlign: "middle",
    },
  })

  translatedWrapperNode.appendChild(container)
}
