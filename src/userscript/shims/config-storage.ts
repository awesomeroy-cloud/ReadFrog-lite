import type { UserscriptConfig } from "../platform/storage"
import type { Config } from "@/types/config/config"
import { DEFAULT_USERSCRIPT_CONFIG, toExtensionConfig } from "../platform/storage"

let activeConfig: UserscriptConfig = structuredClone(DEFAULT_USERSCRIPT_CONFIG)
let cachedExtConfig: Config | null = null

export function setActiveUserscriptConfig(next: UserscriptConfig): void {
  activeConfig = next
  cachedExtConfig = null
}

export function getActiveUserscriptConfig(): UserscriptConfig {
  return activeConfig
}

export function getLocalConfig(): Promise<Config> {
  cachedExtConfig ??= toExtensionConfig(activeConfig)
  return Promise.resolve(cachedExtConfig)
}

export function setLocalConfig(_config: Config): Promise<void> {
  return Promise.resolve()
}
