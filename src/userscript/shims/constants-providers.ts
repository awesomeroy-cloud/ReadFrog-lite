import type { AllProviderTypes, ProviderAttribution, ProviderInfo } from "@read-frog/providers"
import {
  API_PROVIDER_TYPES,
  NON_API_TRANSLATE_PROVIDERS,
  PROVIDER_INFO,
  PURE_TRANSLATE_PROVIDERS,
  TRANSLATE_PROVIDER_TYPES,
} from "@read-frog/providers"
import { omit, pick } from "@/types/utils"

export const PROVIDER_ATTRIBUTION: ProviderAttribution = {
  websiteUrl: "https://github.com/awesomeroy-cloud/ReadFrog-lite",
}

export type ProviderItem = ProviderInfo & { logo: () => string }

export const PROVIDER_ITEMS = Object.fromEntries(
  Object.entries(PROVIDER_INFO).map(([type, info]) => [type, { ...info, logo: () => "" }]),
) as Record<AllProviderTypes, ProviderItem>

export const NON_API_TRANSLATE_PROVIDER_ITEMS = pick(PROVIDER_ITEMS, NON_API_TRANSLATE_PROVIDERS)
export const TRANSLATE_PROVIDER_ITEMS = pick(PROVIDER_ITEMS, TRANSLATE_PROVIDER_TYPES)
export const PURE_TRANSLATE_PROVIDER_ITEMS = pick(
  TRANSLATE_PROVIDER_ITEMS,
  PURE_TRANSLATE_PROVIDERS,
)
export const LLM_PROVIDER_ITEMS = omit(TRANSLATE_PROVIDER_ITEMS, PURE_TRANSLATE_PROVIDERS)
export const API_PROVIDER_ITEMS = pick(PROVIDER_ITEMS, API_PROVIDER_TYPES)

export function getDefaultProviderDescription(): string | undefined {
  return undefined
}

export function buildDefaultProviderConfigList() {
  return []
}

export function getProviderItemName(providerType: string): string {
  return PROVIDER_ITEMS[providerType as AllProviderTypes]?.name ?? providerType
}
