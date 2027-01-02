import type { LanguageTag } from "@read-frog/definitions"
import type { PanelTarget } from "@/entrypoints/sidepanel/host/types"
import type { SidePanelToolId, SidePanelToolRequest } from "@/entrypoints/sidepanel/tools"
import type {
  BackgroundGenerateTextPayload,
  BackgroundGenerateTextResponse,
} from "@/types/background-generate-text"
import type { Config } from "@/types/config/config"
import type { TranslationTextFormat } from "@/types/config/translate"
import type { EdgeTTSHealthStatus } from "@/types/edge-tts"
import type { ProxyRequest, ProxyResponse } from "@/types/proxy-fetch"
import type {
  TTSPlaybackStartRequest,
  TTSPlaybackStartResponse,
  TTSPlaybackStopRequest,
} from "@/types/tts-playback"
import type {
  CustomTTSListVoicesRequest,
  CustomTTSListVoicesResponse,
  TTSSynthesizeRequest,
  TTSSynthesizeWireResponse,
} from "@/types/tts-synthesize"
import type { ActivePage, PageState } from "@/utils/chat/page-state"
import type {
  ChatConversationSnapshot,
  ChatConversationSummary,
  ChatFollowUpRequest,
  ChatFollowUpResult,
  ChatHighlightsOpenResult,
  ChatToolCatalog,
  PageHighlight,
} from "@/utils/chat/types"
import type { SelectionMenuAction } from "@/utils/context-menu"
import type { DiagnosticsReport } from "@/utils/diagnostics/report"
import type { GlossarySnapshot } from "@/utils/glossary/active-matcher"
import type { MatchedTerm } from "@/utils/glossary/types"
import type { ReadablePage } from "@/utils/html-to-markdown"
import type { InPagePanelHostInfo, InPagePanelPush } from "@/utils/in-page-panel"
import type { InPagePopupHostInfo } from "@/utils/in-page-popup"
import type { LogRecord } from "@/utils/logging/logger"
import type { ForwardingLogContext } from "@/utils/logging/stored-record"
import type { PromptableProviderRef, SerializableProviderRef } from "@/utils/providers/provider-ref"
import type { EdgeTTSVoice } from "@/utils/server/edge-tts/types"
import { defineExtensionMessaging } from "@webext-core/messaging"

export type SidePanelToggleResult =
  | { ok: true; action: "opened" | "closed" }
  | { ok: false; reason: "missing-tab" | "toggle-failed" }

interface ProtocolMap {
  // navigation
  openPage: (data: { url: string; active?: boolean }) => void
  openOptionsPage: (data?: { route?: `/${string}` }) => void
  sidePanelSelectionChanged: (data: { text: string }) => void
  toggleSidePanel: (data?: { tab: { id: number; windowId?: number } }) => SidePanelToggleResult
  openSidePanelTool: (data: { tool: SidePanelToolId }) => boolean
  takeSidePanelTool: (data: { windowId: number }) => SidePanelToolRequest | null
  sidePanelToolRequested: () => void
  sidePanelMenuOpened: (data: { windowId: number }) => void
  sidePanelMenuAction: (data: { windowId: number; action: SelectionMenuAction }) => void
  sidePanelChatFollowUp: (data: {
    request: ChatFollowUpRequest
    page: ActivePage | null
    target: PanelTarget
  }) => ChatFollowUpResult
  chatFollowUp: (data: ChatFollowUpRequest) => ChatFollowUpResult
  openChatWithHighlights: (data: { count: number }) => ChatHighlightsOpenResult
  getPageHighlights: () => PageHighlight[]
  // in-page side panel
  toggleInPagePanel: (data: { token: string }) => "opened" | "closed" | "unavailable"
  showInPagePanel: (data: { token: string; pushes: InPagePanelPush[] }) => boolean
  pushToInPagePanel: (data: InPagePanelPush) => void
  closeInPagePanel: () => void
  inPagePanelClosed: () => void
  getInPagePanelToReopen: () => string | null
  getInPagePanelHost: () => InPagePanelHostInfo | null
  getInPagePanelChat: () => string | null
  setInPagePanelChat: (data: { chatId: string }) => void
  readInPagePanelPageState: () => PageState
  // in-page popup
  openInPagePopup: () => string | null
  inPagePopupClosed: (data: { token: string }) => void
  getInPagePopupHost: () => InPagePopupHostInfo | null
  toggleOwnTabPageTranslationDiagnostics: () => void
  // config
  getInitialConfig: () => Config | null
  // glossary
  getGlossarySnapshot: (data: {
    url: string | undefined
    targetLang: LanguageTag
  }) => Promise<GlossarySnapshot>
  // translation state
  getEnablePageTranslationFromContentScript: () => Promise<boolean>
  tryToSetEnablePageTranslationByTabId: (data: { tabId: number; enabled: boolean }) => void
  tryToSetEnablePageTranslationOnContentScript: (data: { enabled: boolean }) => void
  setAndNotifyPageTranslationStateChangedByManager: (data: {
    enabled: boolean
    url?: string
    userInitiated?: boolean
  }) => void
  notifyTranslationStateChanged: (data: { enabled: boolean }) => void
  ensureIframeHostContentInjected: (data: { tabId?: number }) => void
  injectCurrentIframesAfterTopFrameNodeTranslation: () => void
  activateSameOriginIframeSelectionRuntime: () => boolean
  getSenderTabUrl: () => string | null
  reportDetectedPageLanguage: (data: {
    detectedCodeOrUnd: LanguageTag | "und"
    url: string
  }) => void
  refreshDetectedPageLanguage: () => void
  getDetectedCode: () => LanguageTag
  detectedPageLanguageChanged: (data: { detectedCode: LanguageTag }) => void
  askManagerToTogglePageTranslation: (data: { enabled: boolean }) => void
  openSelectionTranslationFromContextMenu: (data: { selectionText: string }) => void
  openSelectionCustomActionFromContextMenu: (data: {
    actionId: string
    selectionText: string
  }) => void
  readAloudSelectionFromContextMenu: (data: { selectionText: string }) => void
  hideSelectionToolbarUntilReload: () => void
  isSelectionToolbarHiddenUntilReload: () => boolean
  selectionToolbarHiddenUntilReload: () => void
  togglePageTranslationDiagnostics: () => void
  // request
  enqueueTranslateRequest: (data: {
    providerRef: SerializableProviderRef
    text: string
    langConfig: Config["language"]
    scheduleAt: number
    hash: string
    textFormat?: TranslationTextFormat
    preserveLineBreaks?: boolean
    webTitle?: string | null
    webDescription?: string | null
    webContent?: string | null
    webSummary?: string | null
    sessionId?: string
    forceRetranslation?: boolean
    glossaryTerms?: MatchedTerm[]
    glossaryRevision?: number
  }) => Promise<string>
  enqueueTranslateBatch: (data: {
    providerRef: SerializableProviderRef
    langConfig: Config["language"]
    webTitle?: string | null
    webDescription?: string | null
    webContent?: string | null
    webSummary?: string | null
    sessionId?: string
    glossaryRevision?: number
    items: Array<{
      text: string
      scheduleAt: number
      hash: string
      textFormat?: TranslationTextFormat
      preserveLineBreaks?: boolean
      forceRetranslation?: boolean
      glossaryTerms?: MatchedTerm[]
    }>
  }) => Promise<
    Array<{ ok: true; translation: string } | { ok: false; error: string; cancelled?: boolean }>
  >
  getCachedTranslationsBatch: (data: { hashes: string[] }) => Promise<Record<string, string>>
  cancelPageTranslationRequests: (data: { sessionId: string }) => void
  getOrGenerateWebPageSummary: (data: {
    providerRef: SerializableProviderRef
    webTitle: string
    webContent: string
  }) => Promise<string | null>
  enqueueSubtitlesTranslateRequest: (data: {
    text: string
    langConfig: Config["language"]
    providerRef: SerializableProviderRef
    scheduleAt: number
    hash: string
    webTitle?: string | null
    webDescription?: string | null
    summary?: string | null
    glossaryTerms?: MatchedTerm[]
    glossaryRevision?: number
  }) => Promise<string>
  getCachedTranslation: (data: { hash: string }) => Promise<string | null>
  cacheTranslation: (data: { hash: string; translation: string }) => Promise<void>
  translateSubtitleWithMachine: (data: {
    text: string
    langConfig: Config["language"]
    hash: string
  }) => Promise<string>
  getSubtitlesSummary: (data: {
    videoTitle: string
    subtitlesContext: string
    providerRef: PromptableProviderRef
  }) => Promise<string | null>
  getCachedVideoSummary: (data: {
    transcript: string
    targetLanguage: string
    providerRef: PromptableProviderRef
  }) => Promise<string | null>
  saveVideoSummary: (data: {
    transcript: string
    targetLanguage: string
    providerRef: PromptableProviderRef
    summary: string
  }) => Promise<void>
  backgroundGenerateText: (
    data: BackgroundGenerateTextPayload,
  ) => Promise<BackgroundGenerateTextResponse>
  aiSegmentSubtitles: (data: {
    jsonContent: string
    providerRef: PromptableProviderRef
    recut?: boolean
  }) => Promise<string>
  // recovery reset
  resetConfigForReinstall: (data: { config: Config }) => void
  // network proxy
  backgroundFetch: (data: ProxyRequest) => Promise<ProxyResponse>
  // local log
  storeLogRecords: (data: { context: ForwardingLogContext; records: LogRecord[] }) => void
  getDiagnosticsReport: () => Promise<DiagnosticsReport>
  // cache management
  clearAllTranslationRelatedCache: () => Promise<void>
  clearAiSegmentationCache: () => Promise<void>
  // tts
  ttsSynthesize: (data: TTSSynthesizeRequest) => Promise<TTSSynthesizeWireResponse>
  ttsListCustomVoices: (data: CustomTTSListVoicesRequest) => Promise<CustomTTSListVoicesResponse>
  edgeTtsListVoices: () => Promise<EdgeTTSVoice[]>
  edgeTtsHealthCheck: () => Promise<EdgeTTSHealthStatus>
  ttsPlaybackPrepare: () => Promise<{ ok: true }>
  ttsPlaybackStart: (data: TTSPlaybackStartRequest) => Promise<TTSPlaybackStartResponse>
  ttsPlaybackStop: (data: TTSPlaybackStopRequest) => Promise<{ ok: true }>
  ttsOffscreenPlay: (data: TTSPlaybackStartRequest) => Promise<TTSPlaybackStartResponse>
  ttsOffscreenStop: (data: TTSPlaybackStopRequest) => Promise<{ ok: true }>
  // chat
  chatParseHtml: (data: { html: string; url: string }) => ReadablePage
  chatLoad: (data: { chatId: string }) => ChatConversationSnapshot | null
  chatList: () => ChatConversationSummary[]
  chatDelete: (data: { chatId: string }) => void
  chatTools: () => ChatToolCatalog
  chatStop: (data: { chatId: string }) => void
}

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>()
