import "@/utils/zod-config"
import type { Config, UiLanguage } from "@/types/config/config"
import { browser, defineBackground } from "#imports"
import { storageAdapter } from "@/utils/atoms/storage-adapter"
import { CONFIG_STORAGE_KEY } from "@/utils/constants/config"
import { initI18n, setUiLanguage } from "@/utils/i18n"
import { ensureInstalledAtRecorded } from "@/utils/install-time"
import { createLogger } from "@/utils/logging/logger"
import { setupBackgroundLogging } from "@/utils/logging/setup-background"
import { onMessage, sendMessage } from "@/utils/message"
import { openOptionsPage } from "@/utils/navigation"
import { isSidePanelEnabled } from "@/utils/side-panel"
import { runAiSegmentSubtitles } from "./ai-segmentation"
import { dispatchBackgroundStreamPort } from "./background-stream"
import { initializeActionIcons, registerActionIconListeners } from "./browser-action-icon"
import { dispatchChatPort, setupChatMessageHandlers } from "./chat"
import { refreshChatBadge } from "./chat/badge"
import { startChatFollowUp } from "./chat/follow-up"
import { ensureInitializedConfig } from "./config"
import { setUpConfigBackup } from "./config-backup"
import { initializeContextMenu, registerContextMenuListeners } from "./context-menu"
import {
  cleanupAllAiSegmentationCache,
  cleanupAllSummaryCache,
  cleanupAllTranslationCache,
  setUpDatabaseCleanup,
} from "./db-cleanup"
import { setupDiagnosticsHandlers } from "./diagnostics"
import { setupEdgeTTSMessageHandlers } from "./edge-tts"
import { setupGlossaryMessageHandlers } from "./glossary"
import { setupIframeInjection } from "./iframe-injection"
import { createInPagePanels, setupInPagePanelMessageHandler } from "./in-page-panel"
import { setupInPagePopupMessageHandler } from "./in-page-popup"
import { setupLLMGenerateTextMessageHandlers } from "./llm-generate-text"
import { dispatchPageTranslationBatchPort, setupPageTranslationHandlers } from "./page-translation"
import { proxyFetch } from "./proxy-fetch"
import { setupSelectionToolbarHiddenUntilReload } from "./selection-toolbar-hidden"
import { setupSidePanelMessageHandler, syncSidePanelEnabled } from "./side-panel"
import { setupSubtitlesTranslationHandlers } from "./subtitles-translation"
import { translationMessage } from "./translation-signal"
import { setupTTSPlaybackMessageHandlers } from "./tts-playback"
import { setupVideoSummaryHandlers } from "./video-summary"

const log = createLogger("background")

export default defineBackground({
  type: "module",
  main: () => {
    setupBackgroundLogging()
    setupDiagnosticsHandlers()
    log.debug("Hello background!", { id: browser.runtime.id })

    browser.runtime.onInstalled.addListener(async () => {
      await ensureInstalledAtRecorded()
      await ensureInitializedConfig()
    })

    onMessage("openPage", async (message) => {
      const { url, active } = message.data
      log.debug("openPage", { url, active })
      await browser.tabs.create({ url, active: active ?? true })
    })

    onMessage("openOptionsPage", async (message) => {
      log.debug("openOptionsPage", { data: message.data })
      await openOptionsPage(message.data)
    })

    const inPagePanels = createInPagePanels()
    setupInPagePanelMessageHandler({
      panels: inPagePanels,
      registerMessageHandler: onMessage,
      tabs: browser.tabs,
    })
    setupInPagePopupMessageHandler({
      registerMessageHandler: onMessage,
      windows: browser.windows,
      tabs: browser.tabs,
    })
    setupSidePanelMessageHandler({
      extensionBrowser: browser,
      registerMessageHandler: onMessage,
      inPage: inPagePanels,
      notifyToolRequested: () => {
        void sendMessage("sidePanelToolRequested", undefined).catch(() => {})
      },
      startFollowUp: startChatFollowUp,
    })

    onMessage("aiSegmentSubtitles", async (message) => {
      try {
        return await runAiSegmentSubtitles(message.data)
      } catch (error) {
        log.error("aiSegmentSubtitles failed", { error })
        throw error
      }
    })

    browser.runtime.onConnect.addListener((port) => {
      if (dispatchPageTranslationBatchPort(port)) return
      if (!dispatchBackgroundStreamPort(port)) dispatchChatPort(port)
    })
    setupChatMessageHandlers(() => backgroundReady)

    onMessage("clearAllTranslationRelatedCache", async () => {
      await cleanupAllTranslationCache()
      await cleanupAllSummaryCache()
    })

    onMessage("clearAiSegmentationCache", async () => {
      await cleanupAllAiSegmentationCache()
    })

    translationMessage()
    registerActionIconListeners()
    void initializeActionIcons()

    setupPageTranslationHandlers()
    setupSubtitlesTranslationHandlers()
    setupVideoSummaryHandlers()
    void setUpDatabaseCleanup()
    setUpConfigBackup()

    let currentUiLanguage: UiLanguage | undefined
    let currentSidePanelEnabled: boolean | undefined
    let sidePanelSync: Promise<void> = Promise.resolve()
    const backgroundReady = (async () => {
      const config = await ensureInitializedConfig()
      currentUiLanguage = config?.uiLanguage ?? "zh-CN"
      currentSidePanelEnabled = config ? isSidePanelEnabled(config) : false
      await syncSidePanelEnabled({
        extensionBrowser: browser,
        enabled: currentSidePanelEnabled,
      })
      await initI18n(currentUiLanguage)
    })()

    registerContextMenuListeners(() => backgroundReady, inPagePanels)

    proxyFetch()
    setupGlossaryMessageHandlers()
    setupEdgeTTSMessageHandlers()
    setupLLMGenerateTextMessageHandlers()
    setupTTSPlaybackMessageHandlers()

    setupIframeInjection()
    setupSelectionToolbarHiddenUntilReload()

    void (async () => {
      await backgroundReady
      void initializeContextMenu()
    })()

    storageAdapter.watch<Config>(CONFIG_STORAGE_KEY, (newConfig) => {
      void (async () => {
        await backgroundReady
        const nextSidePanelEnabled = isSidePanelEnabled(newConfig)
        if (nextSidePanelEnabled !== currentSidePanelEnabled) {
          currentSidePanelEnabled = nextSidePanelEnabled
          sidePanelSync = sidePanelSync.then(() =>
            syncSidePanelEnabled({
              extensionBrowser: browser,
              enabled: nextSidePanelEnabled,
            }),
          )
          void refreshChatBadge()
        }
        if (newConfig.uiLanguage === currentUiLanguage) return
        currentUiLanguage = newConfig.uiLanguage
        await setUiLanguage(newConfig.uiLanguage)
      })()
    })
  },
})
