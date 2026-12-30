import type { ProviderConfig } from "@read-frog/providers"
import type { Config } from "@/types/config/config"
import type { FeatureTag } from "@/utils/features"
import { isLLMProvider, isTranslateProvider } from "@read-frog/providers"
import { isShown } from "@/utils/features"
import { isSidePanelEnabled } from "@/utils/side-panel"
import { mergeWithArrayOverwrite } from "../atoms/config"
import { getProviderConfigById } from "../config/helpers"

export const FEATURE_KEYS = [
  "pageTranslation",
  "videoSubtitles",
  "selectionTranslation",
  "inputTranslation",
  "chat",
] as const

export type FeatureKey = (typeof FEATURE_KEYS)[number]

export interface FeatureProviderDef {
  getProviderId: (config: Config) => string
  configPath: readonly string[]
  isProvider: (provider: string) => boolean
  feature?: FeatureTag
  isAvailable?: (config: Config) => boolean
}

export const FEATURE_PROVIDER_DEFS = {
  pageTranslation: {
    isProvider: isTranslateProvider,
    getProviderId: (c: Config) => c.pageTranslation.providerId,
    configPath: ["pageTranslation", "providerId"],
    feature: "pageTranslation",
  },
  videoSubtitles: {
    isProvider: isTranslateProvider,
    getProviderId: (c: Config) => c.videoSubtitles.providerId,
    configPath: ["videoSubtitles", "providerId"],
    feature: "videoSubtitles",
  },
  selectionTranslation: {
    isProvider: isTranslateProvider,
    getProviderId: (c: Config) => c.selectionToolbar.features.translate.providerId,
    configPath: ["selectionToolbar", "features", "translate", "providerId"],
  },
  inputTranslation: {
    isProvider: isTranslateProvider,
    getProviderId: (c: Config) => c.inputTranslation.providerId,
    configPath: ["inputTranslation", "providerId"],
    feature: "inputTranslation",
  },
  chat: {
    isProvider: isLLMProvider,
    getProviderId: (c: Config) => c.chat.providerId,
    configPath: ["chat", "providerId"],
    isAvailable: isSidePanelEnabled,
  },
} as const satisfies Record<FeatureKey, FeatureProviderDef>

export function getAvailableFeatureKeys(config: Config): FeatureKey[] {
  return FEATURE_KEYS.filter(
    (key) => (FEATURE_PROVIDER_DEFS[key] as FeatureProviderDef).isAvailable?.(config) ?? true,
  )
}

export function getShownFeatureKeys(config: Config): FeatureKey[] {
  return getAvailableFeatureKeys(config).filter((key) =>
    isShown(config, (FEATURE_PROVIDER_DEFS[key] as FeatureProviderDef).feature),
  )
}

export const FEATURE_KEY_I18N_MAP = {
  pageTranslation: "pageTranslation",
  videoSubtitles: "videoSubtitles",
  selectionTranslation: "selectionTranslation",
  inputTranslation: "inputTranslation",
  chat: "chat",
} as const satisfies Record<FeatureKey, string>

export type FeatureLabelI18nKey =
  `options.apiProviders.featureProviders.features.${(typeof FEATURE_KEY_I18N_MAP)[FeatureKey]}`

export function getFeatureLabelI18nKey(featureKey: FeatureKey): FeatureLabelI18nKey {
  return `options.apiProviders.featureProviders.features.${FEATURE_KEY_I18N_MAP[featureKey]}`
}

export type FeatureDescriptionI18nKey =
  `options.apiProviders.featureProviders.descriptions.${(typeof FEATURE_KEY_I18N_MAP)[FeatureKey]}`

export function getFeatureDescriptionI18nKey(featureKey: FeatureKey): FeatureDescriptionI18nKey {
  return `options.apiProviders.featureProviders.descriptions.${FEATURE_KEY_I18N_MAP[featureKey]}`
}

export function resolveProviderConfig(config: Config, featureKey: FeatureKey) {
  const providerConfig = resolveProviderConfigOrNull(config, featureKey)
  if (!providerConfig) {
    const providerId = FEATURE_PROVIDER_DEFS[featureKey].getProviderId(config)
    throw new Error(`No provider config for id "${providerId}" (feature "${featureKey}")`)
  }
  return providerConfig
}

export function resolveProviderConfigOrNull(
  config: Config,
  featureKey: FeatureKey,
): ProviderConfig | null {
  const def = FEATURE_PROVIDER_DEFS[featureKey]
  const providerId = def.getProviderId(config)
  return getProviderConfigById(config.providersConfig, providerId) ?? null
}

export function buildFeatureProviderPatch(
  assignments: Partial<Record<FeatureKey, string>>,
): Partial<Config> {
  let patch: Record<string, unknown> = {}

  for (const key of FEATURE_KEYS) {
    const newId = assignments[key]
    if (newId === undefined) continue

    const def = FEATURE_PROVIDER_DEFS[key]
    const fragment: Record<string, unknown> = {}
    let current: Record<string, unknown> = fragment
    for (let i = 0; i < def.configPath.length - 1; i++) {
      const next: Record<string, unknown> = {}
      current[def.configPath[i]!] = next
      current = next
    }
    current[def.configPath[def.configPath.length - 1]!] = newId
    patch = mergeWithArrayOverwrite(patch, fragment)
  }

  return patch
}
