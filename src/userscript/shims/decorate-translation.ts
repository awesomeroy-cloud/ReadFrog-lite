import type { TranslationNodeStyleConfig } from "@/types/config/translate"
import { camelCase } from "case-anything"
import {
  CUSTOM_TRANSLATION_NODE_ATTRIBUTE,
  TRANSLATION_NODE_STYLE,
} from "@/utils/constants/translation-node-style"
import { getContainingShadowRoot, getOwnerDocument } from "@/utils/host/dom/node"
import {
  clearCustomCSS,
  ensureCustomCSS,
  ensurePresetStyles,
} from "@/utils/host/translate/ui/style-injector"

const customTranslationNodeAttribute = camelCase(CUSTOM_TRANSLATION_NODE_ATTRIBUTE)
const validPresets = new Set<string>(TRANSLATION_NODE_STYLE)

export async function decorateTranslationNode(
  translatedNode: HTMLElement,
  styleConfig: TranslationNodeStyleConfig,
): Promise<void> {
  if (!validPresets.has(styleConfig.preset)) return

  const root = getContainingShadowRoot(translatedNode) ?? getOwnerDocument(translatedNode)
  if (styleConfig.isCustom && styleConfig.customCSS) {
    translatedNode.dataset[customTranslationNodeAttribute] = "custom"
    await ensureCustomCSS(root, styleConfig.customCSS)
    return
  }

  translatedNode.dataset[customTranslationNodeAttribute] = styleConfig.preset
  ensurePresetStyles(root)
  await clearCustomCSS(root)
}
