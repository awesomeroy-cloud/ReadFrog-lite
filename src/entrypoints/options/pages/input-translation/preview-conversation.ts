import type { SupportedUiLocale } from "@/utils/i18n/locales"

/**
 * A client's message and the seller's reply to it, as the preview's chat shows them: the reply
 * written in the reader's language, and what input translation turns it into, in the client's.
 */
export interface PreviewConversation {
  clientMessage: string
  reply: string
  translatedReply: string
}

const ENGLISH_CLIENT_MESSAGE = "Hi, what's your best price for 500 units to Hamburg?"
const ENGLISH_REPLY =
  "Sure. It's $12.80 per unit, CIF Hamburg, shipped within 25 days of your deposit."

function toEnglishClient(reply: string): PreviewConversation {
  return { clientMessage: ENGLISH_CLIENT_MESSAGE, reply, translatedReply: ENGLISH_REPLY }
}

// The client writes in English, and to an English UI in French (see preview-passage.ts). French
// puts a no-break space before "?" and ":".
export const PREVIEW_CONVERSATIONS: Record<SupportedUiLocale, PreviewConversation> = {
  en: {
    clientMessage: "Bonjour, votre meilleur prix pour 500 unités à Hambourg\u00A0?",
    reply: ENGLISH_REPLY,
    translatedReply:
      "Bien sûr\u00A0: 12,80\u00A0$ l’unité, CIF Hambourg, expédition sous 25 jours après l’acompte.",
  },
  "zh-CN": toEnglishClient("没问题，每件 12.80 美元，CIF 汉堡，收到定金后 25 天内发货。"),
}
