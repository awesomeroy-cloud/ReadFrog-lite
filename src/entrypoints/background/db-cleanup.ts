import type { Table } from "dexie"
import { browser } from "#imports"
import { pruneChatImages } from "@/utils/chat/image-store"
import { db } from "@/utils/db/dexie/db"
import { createLogger } from "@/utils/logging/logger"
import { clearTranslationCacheMemory } from "./translation-cache-store"

const log = createLogger("background/db-cleanup")

export const CHECK_INTERVAL_MINUTES = 24 * 60

export const TRANSLATION_CACHE_CLEANUP_ALARM = "cache-cleanup"
export const TRANSLATION_CACHE_MAX_AGE_MINUTES = 7 * 24 * 60

export const SUMMARY_CACHE_CLEANUP_ALARM = "summary-cache-cleanup"
export const SUMMARY_CACHE_MAX_AGE_MINUTES = 7 * 24 * 60

export const AI_SEGMENTATION_CACHE_CLEANUP_ALARM = "ai-segmentation-cache-cleanup"
export const AI_SEGMENTATION_CACHE_MAX_AGE_MINUTES = 7 * 24 * 60

export const CHAT_IMAGE_CLEANUP_ALARM = "chat-image-cleanup"

export async function setUpDatabaseCleanup() {
  const cleanupJobs = new Map<string, () => Promise<void>>([
    [
      TRANSLATION_CACHE_CLEANUP_ALARM,
      createCacheCleanup({
        table: db.translationCache,
        maxAgeMinutes: TRANSLATION_CACHE_MAX_AGE_MINUTES,
        label: "Translation cache",
      }),
    ],
    [
      SUMMARY_CACHE_CLEANUP_ALARM,
      createCacheCleanup({
        table: db.articleSummaryCache,
        maxAgeMinutes: SUMMARY_CACHE_MAX_AGE_MINUTES,
        label: "Summary cache",
      }),
    ],
    [
      AI_SEGMENTATION_CACHE_CLEANUP_ALARM,
      createCacheCleanup({
        table: db.aiSegmentationCache,
        maxAgeMinutes: AI_SEGMENTATION_CACHE_MAX_AGE_MINUTES,
        label: "AI segmentation cache",
      }),
    ],
    [CHAT_IMAGE_CLEANUP_ALARM, cleanupChatImages],
  ])

  browser.alarms.onAlarm.addListener(async (alarm) => {
    await cleanupJobs.get(alarm.name)?.()
  })

  for (const name of cleanupJobs.keys()) {
    if (!(await browser.alarms.get(name))) {
      void browser.alarms.create(name, {
        delayInMinutes: 1,
        periodInMinutes: CHECK_INTERVAL_MINUTES,
      })
    }
  }
}

function createCacheCleanup({
  table,
  maxAgeMinutes,
  label,
}: {
  table: Pick<Table<{ createdAt: Date }>, "where">
  maxAgeMinutes: number
  label: string
}) {
  return async () => {
    try {
      const cutoffDate = new Date(Date.now() - maxAgeMinutes * 60 * 1000)
      const deletedCount = await table.where("createdAt").below(cutoffDate).delete()

      if (deletedCount > 0) {
        log.info("Deleted expired entries", { label, deletedCount })
      }
    } catch (error) {
      log.error("Failed to delete expired entries", { label, error })
    }
  }
}

async function cleanupChatImages() {
  try {
    const deletedCount = await pruneChatImages()
    if (deletedCount > 0) log.info("Deleted Chat images no message names", { deletedCount })
  } catch (error) {
    log.error("Failed to delete Chat images no message names", { error })
  }
}

export async function cleanupAllTranslationCache() {
  try {
    clearTranslationCacheMemory()
    await db.translationCache.clear()
    log.info("Deleted all translation cache entries")
  } catch (error) {
    log.error("Failed to cleanup all cache", { error })
    throw error
  }
}

export async function cleanupAllSummaryCache() {
  try {
    await db.articleSummaryCache.clear()
    log.info("Deleted all article summary cache entries")
  } catch (error) {
    log.error("Failed to cleanup all summary cache", { error })
    throw error
  }
}

export async function cleanupAllAiSegmentationCache() {
  try {
    await db.aiSegmentationCache.clear()
    log.info("AI segmentation cache cleanup: Deleted all entries")
  } catch (error) {
    log.error("Failed to cleanup all AI segmentation cache", { error })
    throw error
  }
}
