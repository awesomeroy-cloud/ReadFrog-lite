import type { LanguageTag } from "@read-frog/definitions"
import type { SupportedUiLocale } from "@/utils/i18n/locales"
import { getUiLocale } from "@/utils/i18n"

/**
 * The video in the Chat page's preview and what Chat says it is about. The video is in English, or
 * in French for an English UI (see preview-passage.ts); the rest is in the UI's language.
 */
export interface PreviewVideo {
  lang: LanguageTag
  title: string
  /** The subtitle on screen, and its translation. Each has one line of the player. */
  subtitle: string
  subtitleTranslation: string
  /** Chat's summary: where in the video, and what it says there. Each has one line of the panel. */
  points: readonly [PreviewPoint, PreviewPoint, PreviewPoint]
}

interface PreviewPoint {
  time: string
  text: string
}

function points(texts: readonly [string, string, string]): PreviewVideo["points"] {
  return [
    { time: "0:35", text: texts[0] },
    { time: "2:10", text: texts[1] },
    { time: "4:48", text: texts[2] },
  ]
}

function englishVideo(
  subtitleTranslation: string,
  texts: readonly [string, string, string],
): PreviewVideo {
  return {
    lang: "en",
    title: "Polar bears and the melting ice",
    subtitle: "Sea ice is where polar bears hunt for seals.",
    subtitleTranslation,
    points: points(texts),
  }
}

export const PREVIEW_VIDEOS: Record<SupportedUiLocale, PreviewVideo> = {
  en: {
    lang: "fr",
    title: "Les ours polaires et la banquise",
    subtitle: "Les ours polaires chassent sur la banquise.",
    subtitleTranslation: "Polar bears hunt on the sea ice.",
    points: points([
      "Sea ice is where they hunt seals",
      "It melts earlier, so they go hungry",
      "Some now look for food on land",
    ]),
  },
  "zh-CN": englishVideo("海冰是北极熊捕猎海豹的地方。", [
    "海冰是北极熊捕海豹的地方",
    "冰化得早，它们要饿得更久",
    "有些熊开始上岸找吃的",
  ]),
}

export function getPreviewVideo(): PreviewVideo {
  return PREVIEW_VIDEOS[getUiLocale()]
}
