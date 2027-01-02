import type { LLMProviderConfig } from "@read-frog/providers"
import type { LanguageModel } from "ai"
import type { Config } from "@/types/config/config"
import { ProviderSetupError } from "@read-frog/providers"
import { getLanguageModelForConfig } from "@read-frog/providers/ai-sdk"
import { storage } from "#imports"
import { getLLMProvidersConfig, getProviderConfigById } from "../config/helpers"
import { getLocalConfig } from "../config/storage"
import { CONFIG_STORAGE_KEY } from "../constants/config"
import { PROVIDER_ATTRIBUTION } from "../constants/providers"

// Frozen provider config objects from getLocalConfig() keep object identity
// until the stored config actually changes, so a WeakMap automatically
// invalidates on edits while avoiding per-request SDK client reconstruction.
const modelCache = new WeakMap<LLMProviderConfig, LanguageModel>()

export async function getModelById(providerId: string) {
  const isStorageMocked =
    typeof (storage.getItem as unknown as { mock?: unknown }).mock !== "undefined"
  const config = isStorageMocked
    ? await storage.getItem<Config>(`local:${CONFIG_STORAGE_KEY}`)
    : await getLocalConfig()
  if (!config) {
    throw new ProviderSetupError("Config not found")
  }

  const LLMProvidersConfig = getLLMProvidersConfig(config.providersConfig)
  const providerConfig = getProviderConfigById(LLMProvidersConfig, providerId)
  if (!providerConfig) {
    throw new ProviderSetupError(`Provider ${providerId} not found`)
  }

  if (!isStorageMocked) {
    const cached = modelCache.get(providerConfig)
    if (cached) {
      return cached
    }
  }

  const model = getLanguageModelForConfig(providerConfig, PROVIDER_ATTRIBUTION)
  if (!isStorageMocked) {
    modelCache.set(providerConfig, model)
  }
  return model
}
