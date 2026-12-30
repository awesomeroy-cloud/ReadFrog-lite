import { langLevel } from "@read-frog/definitions"
import {
  DEFAULT_PROVIDER_CONFIG,
  providersConfigSchema,
  storedProviderIdListSchema,
  storedProviderIdSchema,
} from "@read-frog/providers"
import { z } from "zod"
import { TOOL_PERMISSIONS } from "@/utils/chat/permissions"
import {
  DEFAULT_INPUT_TRANSLATION_SHORTCUT_KEY,
  INPUT_TRANSLATION_HOTKEYS,
} from "@/utils/constants/input-translation"
import {
  MAX_SELECTION_OVERLAY_OPACITY,
  MIN_SELECTION_OVERLAY_OPACITY,
} from "@/utils/constants/selection"
import { MIN_SIDE_CONTENT_WIDTH } from "@/utils/constants/side"
import { DEFAULT_TRANSLATION_HUB_SHORTCUT_KEY } from "@/utils/constants/translation-hub"
import { normalizeSelectionToolbarLists } from "@/utils/selection-toolbar-order"
import { betaExperienceSchema } from "./beta-experience"
import { floatingButtonSchema } from "./floating-button"
import { glossaryConfigSchema } from "./glossary"
import { languageDetectionConfigSchema } from "./language-detection"
import { storedLanguageTagSchema } from "./language-tag"
import {
  selectionToolbarBuiltInActionsSchema,
  selectionToolbarCustomActionsSchema,
  selectionToolbarPlacementSchema,
} from "./selection-toolbar"
import { shortcutSchema } from "./shortcut"
import { siteRulesConfigSchema } from "./site-rules"
import { videoSubtitlesSchema } from "./subtitles"
import { DEFAULT_THEME_MODE, themeModeSchema } from "./theme"
import { translateConfigSchema } from "./translate"
import { ttsConfigSchema } from "./tts"

const languageSchema = z.object({
  sourceCode: storedLanguageTagSchema.or(z.literal("auto")),
  targetCode: storedLanguageTagSchema,
  level: langLevel,
})

const selectionToolbarFeatureSchema = z.object({
  enabled: z.boolean(),
  providerId: storedProviderIdSchema,
  shortcut: shortcutSchema,
})

const selectionToolbarSpeakFeatureSchema = z.object({
  enabled: z.boolean(),
  shortcut: shortcutSchema.optional(),
})

const selectionToolbarAnnotationSchema = z
  .object({
    enabled: z.boolean(),
    shortcut: shortcutSchema.optional(),
    modeShortcut: shortcutSchema.optional(),
  })
  .default(() => ({ enabled: true }))

const selectionToolbarSchema = z
  .object({
    enabled: z.boolean(),
    visible: z.boolean().default(true),
    disabledSelectionToolbarPatterns: z.array(z.string()),
    opacity: z.number().min(MIN_SELECTION_OVERLAY_OPACITY).max(MAX_SELECTION_OVERLAY_OPACITY),
    placement: selectionToolbarPlacementSchema.default("followDirection"),
    features: z.object({
      translate: selectionToolbarFeatureSchema,
      speak: selectionToolbarSpeakFeatureSchema,
    }),
    annotation: selectionToolbarAnnotationSchema,
    builtInActions: selectionToolbarBuiltInActionsSchema,
    customActions: selectionToolbarCustomActionsSchema,
    order: z.array(z.string().min(1)).default([]),
    unpinned: z.array(z.string().min(1)).default([]),
  })
  .transform((selectionToolbar) => normalizeSelectionToolbarLists(selectionToolbar))

const sideContentSchema = z.object({
  width: z.number().min(MIN_SIDE_CONTENT_WIDTH),
})

const translationHubSchema = z
  .object({
    enabled: z.boolean().default(true),
    shortcut: shortcutSchema,
    selectedProviderIds: storedProviderIdListSchema.nullable().default(null),
    sourceCode: storedLanguageTagSchema.or(z.literal("auto")).nullable().default(null),
    targetCode: storedLanguageTagSchema.nullable().default(null),
    promptId: z.string().min(1).nullable().default(null),
  })
  .default({
    enabled: true,
    shortcut: DEFAULT_TRANSLATION_HUB_SHORTCUT_KEY,
    selectedProviderIds: null,
    sourceCode: null,
    targetCode: null,
    promptId: null,
  })

const contextMenuSchema = z.object({
  enabled: z.boolean(),
})

const customActionsSchema = z
  .object({
    enabled: z.boolean(),
  })
  .default({ enabled: true })

const inputTranslationLangSchema = z.union([
  z.literal("sourceCode"),
  z.literal("targetCode"),
  storedLanguageTagSchema,
])

const inputTranslationSchema = z.object({
  enabled: z.boolean(),
  providerId: storedProviderIdSchema,
  fromLang: inputTranslationLangSchema,
  toLang: inputTranslationLangSchema,
  enableCycle: z.boolean(),
  hotkey: z.enum(INPUT_TRANSLATION_HOTKEYS).default("tripleSpace"),
  shortcut: shortcutSchema.default(DEFAULT_INPUT_TRANSLATION_SHORTCUT_KEY),
  timeThreshold: z.number().min(100).max(1000),
})

export type InputTranslationLang = z.infer<typeof inputTranslationLangSchema>

const siteControlSchema = z.object({
  mode: z.enum(["blacklist", "whitelist"]),
  blacklistPatterns: z.array(z.string()),
  whitelistPatterns: z.array(z.string()),
})

const uiLanguageSchema = z.enum(["auto", "en", "zh-CN"]).default("zh-CN")
export type UiLanguage = z.infer<typeof uiLanguageSchema>

const sidePanelSchema = z
  .object({
    enabled: z.boolean().default(true),
    followSelection: z.boolean(),
    shortcut: shortcutSchema.optional(),
    translateShortcut: shortcutSchema.optional(),
  })
  .default({ enabled: true, followSelection: false })

const chatSchema = z
  .object({
    providerId: storedProviderIdSchema,
    toolPermissions: z.record(z.string(), z.enum(TOOL_PERMISSIONS)).default({}),
    webAccess: z.boolean().default(true),
    imageInput: z.record(z.string(), z.boolean()).default({}),
  })
  .default({
    providerId: DEFAULT_PROVIDER_CONFIG.openai.id,
    toolPermissions: {},
    webAccess: true,
    imageInput: {},
  })

export const configSchema = z.object({
  language: languageSchema,
  providersConfig: providersConfigSchema,
  pageTranslation: translateConfigSchema,
  languageDetection: languageDetectionConfigSchema,
  tts: ttsConfigSchema,
  floatingButton: floatingButtonSchema,
  selectionToolbar: selectionToolbarSchema,
  sideContent: sideContentSchema,
  betaExperience: betaExperienceSchema,
  contextMenu: contextMenuSchema,
  customActions: customActionsSchema,
  inputTranslation: inputTranslationSchema,
  videoSubtitles: videoSubtitlesSchema,
  siteControl: siteControlSchema,
  siteRules: siteRulesConfigSchema,
  uiLanguage: uiLanguageSchema,
  theme: themeModeSchema.default(DEFAULT_THEME_MODE),
  translationHub: translationHubSchema,
  glossary: glossaryConfigSchema,
  sidePanel: sidePanelSchema,
  chat: chatSchema,
})

export type Config = z.infer<typeof configSchema>
