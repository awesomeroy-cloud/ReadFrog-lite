import type { GeneratedI18nStructure } from "#i18n"
import type { FeatureTag } from "@/utils/features"

export const ROUTE_DEFS = [
  { path: "/" },
  { path: "/preference", titleKey: "options.preference.title" },
  { path: "/shortcuts" },
  { path: "/api-providers", titleKey: "options.apiProviders.title" },
  { path: "/custom-actions", titleKey: "options.selectionToolbar.customActions.title" },
  { path: "/page-translation", titleKey: "options.translation.title" },
  { path: "/video-subtitles", feature: "videoSubtitles", titleKey: "options.videoSubtitles.title" },
  { path: "/floating-button", feature: "floatingButton", titleKey: "options.floatingButton.title" },
  {
    path: "/selection-toolbar",
    feature: "selectionToolbar",
    titleKey: "options.selectionToolbar.title",
  },
  { path: "/context-menu", feature: "contextMenu", titleKey: "options.contextMenu.title" },
  {
    path: "/input-translation",
    feature: "inputTranslation",
    titleKey: "options.inputTranslation.title",
  },
  { path: "/tts", titleKey: "options.tts.title" },
  { path: "/chat", feature: "sidePanel", titleKey: "options.chat.title" },
  { path: "/advanced" },
  { path: "/advanced/glossary", feature: "glossary", titleKey: "options.advanced.glossary.title" },
  { path: "/advanced/glossary/:glossaryId", feature: "glossary" },
  { path: "/advanced/simple-mode", titleKey: "options.simpleMode.title" },
  { path: "/preference/config-backup" },
  { path: "/preference/manual-sync" },
  { path: "/preference/extension-activation" },
  { path: "/preference/shortcuts" },
  { path: "/page-translation/custom-css" },
  { path: "/page-translation/prompts" },
  { path: "/page-translation/translation-control" },
  { path: "/page-translation/translation-control/auto-translate-websites" },
  { path: "/page-translation/translation-control/never-auto-translate-websites" },
  { path: "/page-translation/translation-control/site-rules" },
  { path: "/page-translation/translation-queue" },
  { path: "/video-subtitles/sites", feature: "videoSubtitles" },
  { path: "/video-subtitles/style", feature: "videoSubtitles" },
  { path: "/video-subtitles/style/custom-css", feature: "videoSubtitles" },
  { path: "/video-subtitles/prompts", feature: "videoSubtitles" },
  { path: "/video-subtitles/subtitles-queue", feature: "videoSubtitles" },
] as const satisfies readonly {
  path: string
  feature?: FeatureTag
  titleKey?: keyof GeneratedI18nStructure
}[]

export type RoutePath = (typeof ROUTE_DEFS)[number]["path"]

type SidebarPage = Extract<(typeof ROUTE_DEFS)[number], { titleKey: string }>

export type SidebarPagePath = SidebarPage["path"]

export const SIDEBAR_PAGES = ROUTE_DEFS.filter((def): def is SidebarPage => "titleKey" in def)

export function getPageTitleKey(path: SidebarPagePath): SidebarPage["titleKey"] {
  return SIDEBAR_PAGES.find((page) => page.path === path)!.titleKey
}

const ROUTE_FEATURES = new Map<string, FeatureTag>(
  ROUTE_DEFS.flatMap((def) => ("feature" in def ? [[def.path, def.feature] as const] : [])),
)

export function getRouteFeature(path: RoutePath): FeatureTag | undefined {
  return ROUTE_FEATURES.get(path)
}
