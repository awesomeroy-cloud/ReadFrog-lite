import type { UnresolvedConfigs } from "../atoms/google-drive-sync"
import type { Config } from "@/types/config/config"
import type { ConfigMeta, ConfigValueAndMeta } from "@/types/config/meta"
import { isAPIProviderConfig } from "@read-frog/providers"
import { dequal } from "dequal"
import { configSchema } from "@/types/config/config"
import { createLogger } from "@/utils/logging/logger"
import { getLocalConfigAndMeta, setLocalConfigAndMeta } from "../config/storage"
import { getLastSyncedConfigAndMeta, setLastSyncConfigAndMeta } from "../config/sync"
import { CONFIG_SCHEMA_VERSION } from "../constants/config"
import { GoogleAccountChangedError, getGoogleUserInfo, getValidAccessToken } from "./auth"
import { getRemoteConfigAndMetaWithUserEmail, setRemoteConfigAndMeta } from "./storage"

const log = createLogger("google-drive/sync")

export type SyncAction = "uploaded" | "downloaded" | "same-changes" | "no-change"

export type SyncResult =
  | { status: "success"; action: SyncAction }
  | { status: "unresolved"; data: UnresolvedConfigs }
  | { status: "error"; error: Error }

function fillProviderKeys(target: Config, source: Config): Config {
  const sourceById = new Map(source.providersConfig.map((p) => [p.id, p]))
  let changed = false
  const providersConfig = target.providersConfig.map((provider) => {
    if (!isAPIProviderConfig(provider)) return provider
    const fallback = sourceById.get(provider.id)
    if (!fallback || !isAPIProviderConfig(fallback)) return provider
    const apiKey = provider.apiKey || fallback.apiKey
    const headers = provider.headers ?? fallback.headers
    if (apiKey === provider.apiKey && headers === provider.headers) return provider
    changed = true
    return {
      ...provider,
      ...(apiKey !== undefined ? { apiKey } : {}),
      ...(headers !== undefined ? { headers } : {}),
    }
  })
  return changed ? { ...target, providersConfig } : target
}

function savedNow(lastModifiedAt: number): ConfigMeta {
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    lastModifiedAt,
  }
}

export async function syncMergedConfig(mergedConfig: Config, email: string): Promise<void> {
  try {
    const now = Date.now()
    const accessToken = await getValidAccessToken()
    const current = await getGoogleUserInfo(accessToken)
    if (current.email !== email) {
      throw new GoogleAccountChangedError(email, current.email)
    }

    const validatedConfigResult = configSchema.safeParse(mergedConfig)
    if (!validatedConfigResult.success) {
      log.error("Merged config is invalid, cannot sync merged config")
      throw new Error("Merged config is invalid for syncing")
    }

    const validatedConfig = validatedConfigResult.data
    const meta = savedNow(now)

    await setLocalConfigAndMeta(validatedConfig, meta)
    await setRemoteConfigAndMeta({ value: validatedConfig, meta }, accessToken)
    await setLastSyncConfigAndMeta(validatedConfig, {
      ...meta,
      email,
    })

    log.info("Synced config successfully")
  } catch (error) {
    log.error("Failed to sync config", { error })
    throw error
  }
}

export async function syncConfig(token?: string): Promise<SyncResult> {
  try {
    const lastSyncedConfigValueAndMeta = await getLastSyncedConfigAndMeta()
    const { configValueAndMeta: remoteConfigValueAndMeta, email } =
      await getRemoteConfigAndMetaWithUserEmail(token)
    const localConfigValueAndMeta: ConfigValueAndMeta = await getLocalConfigAndMeta()
    const now = Date.now()

    const fromDrive = (config: Config): Config =>
      fillProviderKeys(config, localConfigValueAndMeta.value)

    if (email !== lastSyncedConfigValueAndMeta?.meta.email) {
      if (remoteConfigValueAndMeta) {
        log.info("Remote config found, saving remote config")
        await setLocalConfigAndMeta(
          fromDrive(remoteConfigValueAndMeta.value),
          remoteConfigValueAndMeta.meta,
        )
        await setLastSyncConfigAndMeta(remoteConfigValueAndMeta.value, {
          ...remoteConfigValueAndMeta.meta,
          email,
          lastSyncedAt: now,
        })
        return { status: "success", action: "downloaded" }
      }
      log.info("No remote config found, uploading local config")
      await setRemoteConfigAndMeta(localConfigValueAndMeta, token)
      await setLastSyncConfigAndMeta(localConfigValueAndMeta.value, {
        ...localConfigValueAndMeta.meta,
        email,
        lastSyncedAt: now,
      })
      return { status: "success", action: "uploaded" }
    }

    const localChangedSinceSync =
      localConfigValueAndMeta.meta.lastModifiedAt > lastSyncedConfigValueAndMeta.meta.lastModifiedAt
    const remoteChangedSinceSync =
      remoteConfigValueAndMeta &&
      remoteConfigValueAndMeta.meta.lastModifiedAt >
        lastSyncedConfigValueAndMeta.meta.lastModifiedAt

    if (localChangedSinceSync && remoteChangedSinceSync) {
      log.info("Both local and remote changed since last sync, checking for conflicts")
      const fromRemote = fromDrive(remoteConfigValueAndMeta.value)

      if (dequal(localConfigValueAndMeta.value, fromRemote)) {
        log.info("Local and remote configurations are the same, no conflicts detected")
        const meta = savedNow(Date.now())
        const mergedConfigValueAndMeta = {
          value: localConfigValueAndMeta.value,
          meta,
        }
        await setLocalConfigAndMeta(mergedConfigValueAndMeta.value, mergedConfigValueAndMeta.meta)
        await setRemoteConfigAndMeta(mergedConfigValueAndMeta, token)
        await setLastSyncConfigAndMeta(mergedConfigValueAndMeta.value, {
          ...mergedConfigValueAndMeta.meta,
          email,
          lastSyncedAt: now,
        })
        return { status: "success", action: "same-changes" }
      }

      return {
        status: "unresolved",
        data: {
          base: lastSyncedConfigValueAndMeta.value,
          local: localConfigValueAndMeta.value,
          remote: fromRemote,
        },
      }
    } else if (localChangedSinceSync) {
      log.info("Local config is newer, uploading local config")
      const uploaded = {
        value: remoteConfigValueAndMeta
          ? fillProviderKeys(localConfigValueAndMeta.value, remoteConfigValueAndMeta.value)
          : localConfigValueAndMeta.value,
        meta: localConfigValueAndMeta.meta,
      }
      if (uploaded.value !== localConfigValueAndMeta.value) {
        await setLocalConfigAndMeta(uploaded.value, uploaded.meta)
      }
      await setRemoteConfigAndMeta(uploaded, token)
      await setLastSyncConfigAndMeta(uploaded.value, {
        ...uploaded.meta,
        email,
        lastSyncedAt: now,
      })
      return { status: "success", action: "uploaded" }
    } else if (remoteChangedSinceSync) {
      log.info("Remote config is newer, downloading remote config")
      await setLocalConfigAndMeta(
        fromDrive(remoteConfigValueAndMeta.value),
        remoteConfigValueAndMeta.meta,
      )
      await setLastSyncConfigAndMeta(remoteConfigValueAndMeta.value, {
        ...remoteConfigValueAndMeta.meta,
        email,
        lastSyncedAt: now,
      })
      return { status: "success", action: "downloaded" }
    }
    log.info("No changes, skipping sync")
    await setLastSyncConfigAndMeta(localConfigValueAndMeta.value, {
      ...localConfigValueAndMeta.meta,
      email,
      lastSyncedAt: now,
    })
    return { status: "success", action: "no-change" }
  } catch (error) {
    log.error("Config sync failed", { error })
    return {
      status: "error",
      error: error instanceof Error ? error : new Error(String(error)),
    }
  }
}
