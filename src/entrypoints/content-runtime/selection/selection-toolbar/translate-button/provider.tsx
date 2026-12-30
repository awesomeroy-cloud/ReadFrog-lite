import type { ReactNode } from "react"
import type { SelectionSession } from "../atoms"
import type { ContextMenuSelection } from "../use-selection-open-request"
import type { SelectionPopoverActions } from "@/components/ui/selection-popover"
import type { SelectionToolbarInlineError } from "@/components/ui/selection-popover/inline-error"
import type { ThinkingSnapshot } from "@/types/background-stream"
import type { PageSource } from "@/utils/page-source"
import { isLLMProviderConfig } from "@read-frog/providers"
import { useAtomValue, useSetAtom } from "jotai"
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react"
import { TranslateIcon } from "@/components/icons/translate-icon"
import { ReadAloudSourceContext } from "@/components/read-aloud-language/use-read-aloud-selection"
import { toastManager } from "@/components/ui/base-ui/toast"
import { SelectionPopover } from "@/components/ui/selection-popover"
import { useSelectionFollowUpOn } from "@/components/ui/selection-popover/follow-up"
import {
  createSelectionToolbarPrecheckError,
  createSelectionToolbarRuntimeError,
  isAbortError,
} from "@/components/ui/selection-popover/inline-error"
import { SelectionToolbarErrorAlert } from "@/components/ui/selection-popover/selection-toolbar-error-alert"
import {
  SelectionToolbarFooterContent,
  SelectionToolbarProviderSelect,
} from "@/components/ui/selection-popover/selection-toolbar-footer-content"
import { SelectionToolbarTitleContent } from "@/components/ui/selection-popover/selection-toolbar-title-content"
import {
  EDITED_SOURCE_REGENERATE_CLASS_NAME,
  useSourceTextEdit,
} from "@/components/ui/selection-popover/source-text-edit"
import { useFeatureOn } from "@/hooks/use-feature-on"
import { configFieldsAtomMap, writeConfigAtom } from "@/utils/atoms/config"
import { buildFeatureProviderPatch } from "@/utils/constants/feature-providers"
import { prepareTranslationText } from "@/utils/host/translate/text-preparation"
import { i18n } from "@/utils/i18n"
import { DOCUMENT_PAGE_SOURCE } from "@/utils/page-source"
import { toSelectionPromptContext } from "@/utils/prompts/selection-context"
import { getSelectableProvidersForCapability } from "@/utils/providers/provider-registry"
import { ShadowWrapperContext } from "@/utils/react-shadow-host/create-shadow-host"
import { notifySelectionLookup } from "../../selection-lookups"
import { getPageSourceTitle, useSelectionSurface } from "../../selection-surface"
import {
  findRecordedSelection,
  getSelectionReadAloudSource,
  isSelectionToolbarOpenAtom,
  selectionSessionAtom,
  selectionToolbarTranslateRequestAtom,
} from "../atoms"
import { useSelectionOpenRequestResolver } from "../use-selection-open-request"
import { useSelectionShortcuts } from "../use-selection-shortcuts"
import { checkSelectionTranslateProvider, translateSelection } from "./dispatch"
import { TargetLanguageSelector } from "./target-language-selector"
import { TranslationContent } from "./translation-content"

interface SelectionTranslatePendingOpenRequest {
  anchor?: { x: number; y: number }
  session: SelectionSession
}

interface SelectionTranslationContextValue {
  prepareToolbarOpen: () => void
  // Opens the translation from the toolbar without its button (from the
  // toolbar's "more" menu), anchored where that button would be.
  openToolbarTranslation: (anchorElement: HTMLElement | null) => void
}

const SelectionTranslationContext = createContext<SelectionTranslationContextValue | null>(null)

function useSelectionTranslationContext() {
  const context = use(SelectionTranslationContext)
  if (!context) {
    throw new Error(
      "Selection translation popover must be used within SelectionTranslationProvider.",
    )
  }

  return context
}

export function useSelectionTranslationPopover() {
  return useSelectionTranslationContext()
}

export function SelectionTranslationProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false)
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null)
  const [popoverSessionKey, setPopoverSessionKey] = useState(0)
  const [translatedText, setTranslatedText] = useState<string | undefined>(undefined)
  const [thinking, setThinking] = useState<ThinkingSnapshot | null>(null)
  const [error, setError] = useState<SelectionToolbarInlineError | null>(null)
  const [isTranslating, setIsTranslating] = useState(false)
  const [rerunNonce, setRerunNonce] = useState(0)
  const [activeSession, setActiveSession] = useState<SelectionSession | null>(null)
  // The text the reader fixed and ran on Regenerate, in place of the
  // selection's; null while it runs on the selection as selected.
  const [sourceText, setSourceText] = useState<string | null>(null)
  const [readAloudSource, setReadAloudSource] = useState(() => getSelectionReadAloudSource(null))
  const [cardPage, setCardPage] = useState<PageSource>(DOCUMENT_PAGE_SOURCE)
  const selectionSurface = useSelectionSurface()
  const shadowWrapper = use(ShadowWrapperContext)
  const selectionSession = useAtomValue(selectionSessionAtom)
  const translateRequest = useAtomValue(selectionToolbarTranslateRequestAtom)
  const providersConfig = useAtomValue(configFieldsAtomMap.providersConfig)
  const selectionToolbar = useAtomValue(configFieldsAtomMap.selectionToolbar)
  const translateOn = useFeatureOn("selectionToolbar.translate")
  const setIsSelectionToolbarOpen = useSetAtom(isSelectionToolbarOpenAtom)
  const setConfig = useSetAtom(writeConfigAtom)
  const abortControllerRef = useRef<AbortController | null>(null)
  const pendingOpenRequestRef = useRef<SelectionTranslatePendingOpenRequest | null>(null)
  const popoverActionsRef = useRef<SelectionPopoverActions | null>(null)
  const lastTranslationRunKeyRef = useRef<string | null>(null)
  const runIdRef = useRef(0)
  const { resolveContextMenuOpenRequest, resolveShortcutOpenRequest } =
    useSelectionOpenRequestResolver(selectionSession)
  const selectionText = sourceText ?? activeSession?.selectionSnapshot.text ?? null
  const paragraphsText = activeSession?.contextSnapshot.text ?? selectionText
  // A fixed text keeps the passage only while the passage still holds it.
  const selectionContext = useMemo(
    () => toSelectionPromptContext(activeSession?.contextSnapshot.paragraphs, selectionText ?? ""),
    [activeSession, selectionText],
  )
  const titleText = getPageSourceTitle(cardPage) || null
  const translateProviders = useMemo(
    () => getSelectableProvidersForCapability("selectionTranslation", providersConfig),
    [providersConfig],
  )
  const translateRequestKey = useMemo(() => JSON.stringify(translateRequest), [translateRequest])
  const followUpOn = useSelectionFollowUpOn()

  // The reader's fix of the selected text ends with a regenerate (which runs
  // it) or a new selection or popover.
  const sourceEdit = useSourceTextEdit(
    selectionText,
    `${popoverSessionKey}:${rerunNonce}:${activeSession?.id ?? ""}`,
  )

  const resetPopoverSession = useCallback((options?: { clearAnchor?: boolean }) => {
    setActiveSession(null)
    setSourceText(null)
    setReadAloudSource(getSelectionReadAloudSource(null))
    setCardPage(DOCUMENT_PAGE_SOURCE)
    if (options?.clearAnchor) {
      setAnchor(null)
    }
  }, [])

  const resetTranslationState = useCallback(() => {
    setIsTranslating(false)
    setTranslatedText(undefined)
    setThinking(null)
    setError(null)
  }, [])

  const cancelCurrentTranslation = useCallback((runId?: number) => {
    if (runId !== undefined && runIdRef.current !== runId) {
      return
    }

    runIdRef.current += 1
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
  }, [])

  // Anchor application is owned by SelectionPopover.Root (via requestOpen) so
  // a pinned popover reused in place never moves.
  const commitOpenRequest = useCallback((request: SelectionTranslatePendingOpenRequest) => {
    pendingOpenRequestRef.current = request
  }, [])

  const applyPendingSession = useCallback(() => {
    const pendingRequest = pendingOpenRequestRef.current

    const session = pendingRequest?.session ?? selectionSession
    setActiveSession(session)
    setSourceText(null)
    setCardPage(selectionSurface.pageSource(session))
    // A shortcut reports the selection anew. While it is the toolbar's, it is
    // read aloud as that one, in the language picked for it, as the speak key
    // reads it.
    setReadAloudSource(
      getSelectionReadAloudSource(
        (session && findRecordedSelection(selectionSession, session.selectionSnapshot.text)) ??
          session,
      ),
    )
    notifySelectionLookup(session)
    setIsSelectionToolbarOpen(false)
    pendingOpenRequestRef.current = null
  }, [selectionSession, selectionSurface, setIsSelectionToolbarOpen])

  const handleProviderChange = useCallback(
    (providerId: string) => {
      void setConfig(buildFeatureProviderPatch({ selectionTranslation: providerId }))
    },
    [setConfig],
  )

  const nextSourceText = sourceEdit.next
  const handleRegenerate = useCallback(() => {
    cancelCurrentTranslation()
    // Runs on the reader's fix, when there is one.
    if (nextSourceText !== null) setSourceText(nextSourceText)
    setRerunNonce((prev) => prev + 1)
  }, [cancelCurrentTranslation, nextSourceText])

  const runTranslation = useCallback(
    async (runId: number) => {
      const preparedText = prepareTranslationText(selectionText)

      if (preparedText === "") {
        if (runIdRef.current === runId) {
          resetTranslationState()
        }
        return
      }

      setIsTranslating(true)
      setTranslatedText(undefined)
      setThinking(null)
      setError(null)

      const provider = translateRequest.provider
      const precheck = checkSelectionTranslateProvider(provider)
      if (precheck || !provider) {
        if (runIdRef.current === runId) {
          setIsTranslating(false)
          setError(
            createSelectionToolbarPrecheckError("translate", precheck ?? "providerUnavailable"),
          )
        }
        return
      }

      try {
        // LLM providers stream, thinking first; a pure translate provider answers in one go.
        const streams = isLLMProviderConfig(provider.config)
        setThinking(streams ? { status: "thinking", text: "" } : null)

        const result = await translateSelection({
          preparedText,
          provider,
          translateRequest,
          selectionContext,
          page: cardPage,
          onChunk: (data) => {
            if (runIdRef.current === runId) {
              setTranslatedText(data.output)
              setThinking(data.thinking)
            }
          },
          registerAbortController: (abortController) => {
            abortControllerRef.current = abortController
          },
        })

        if (runIdRef.current === runId) {
          setThinking(result.thinking)
          setTranslatedText(result.output)
        }
      } catch (caughtError) {
        if (!isAbortError(caughtError) && runIdRef.current === runId) {
          setThinking((prev) => (prev?.text ? { ...prev, status: "complete" } : null))
          setError(createSelectionToolbarRuntimeError("translate", caughtError))
        }
      } finally {
        if (runIdRef.current === runId) {
          abortControllerRef.current = null
          setIsTranslating(false)
        }
      }
    },
    [cardPage, resetTranslationState, selectionContext, selectionText, translateRequest],
  )

  const startTranslation = useEffectEvent((runId: number) => {
    void runTranslation(runId)
  })

  useEffect(() => {
    if (!isOpen) {
      return undefined
    }

    const nextRunKey = JSON.stringify({
      popoverSessionKey,
      rerunNonce,
      sessionId: activeSession?.id ?? null,
      translateRequestKey,
    })
    if (lastTranslationRunKeyRef.current === nextRunKey) {
      return undefined
    }
    lastTranslationRunKeyRef.current = nextRunKey

    const runId = runIdRef.current + 1
    runIdRef.current = runId

    startTranslation(runId)

    return () => {
      cancelCurrentTranslation(runId)
    }
  }, [
    activeSession?.id,
    cancelCurrentTranslation,
    isOpen,
    popoverSessionKey,
    rerunNonce,
    translateRequestKey,
  ])

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      cancelCurrentTranslation()
      resetTranslationState()

      if (nextOpen) {
        setPopoverSessionKey((prev) => prev + 1)
        applyPendingSession()
      } else {
        resetPopoverSession({
          clearAnchor: pendingOpenRequestRef.current === null,
        })
        lastTranslationRunKeyRef.current = null
      }

      setIsOpen(nextOpen)
    },
    [applyPendingSession, cancelCurrentTranslation, resetPopoverSession, resetTranslationState],
  )

  // Pinned popovers are reused in place for a new selection: the window keeps
  // its position, size, and pin state while the translation restreams. All
  // state writes stay in one handler so the translation run-key effect
  // observes exactly one key change.
  const handleReuseRequest = useCallback(() => {
    cancelCurrentTranslation()
    resetTranslationState()
    applyPendingSession()
    // Forces a rerun even when the same selection session is retriggered.
    setRerunNonce((prev) => prev + 1)
  }, [applyPendingSession, cancelCurrentTranslation, resetTranslationState])

  const prepareToolbarOpen = useCallback(() => {
    if (!selectionSession) {
      return
    }

    commitOpenRequest({
      session: selectionSession,
    })
  }, [commitOpenRequest, selectionSession])

  const resolveContextMenuRequest = useCallback(
    (menu: ContextMenuSelection): SelectionTranslatePendingOpenRequest | null => {
      const request = resolveContextMenuOpenRequest(menu)
      if (!request) {
        return null
      }

      return {
        anchor: request.anchor,
        session: request.session,
      }
    },
    [resolveContextMenuOpenRequest],
  )

  const resolveShortcutRequest = useCallback(
    (session: SelectionSession | null): SelectionTranslatePendingOpenRequest | null => {
      const request = resolveShortcutOpenRequest(session)
      if (!request) {
        return null
      }

      return {
        anchor: request.anchor,
        session: request.session,
      }
    },
    [resolveShortcutOpenRequest],
  )

  const openSelectionTranslationRequest = useCallback(
    (
      request: SelectionTranslatePendingOpenRequest | null,
      options?: { showMissingSelectionToast?: boolean },
    ) => {
      if (!request) {
        if (options?.showMissingSelectionToast) {
          const nextError = createSelectionToolbarPrecheckError("translate", "missingSelection")
          toastManager.add({ type: "error", title: nextError.description })
        }
        return
      }

      commitOpenRequest(request)
      popoverActionsRef.current?.requestOpen(request.anchor ?? null)
    },
    [commitOpenRequest],
  )

  const openToolbarTranslation = useCallback(
    (anchorElement: HTMLElement | null) => {
      if (!selectionSession || !anchorElement) {
        return
      }

      const rect = anchorElement.getBoundingClientRect()
      openSelectionTranslationRequest({
        anchor: { x: rect.left, y: rect.top },
        session: selectionSession,
      })
    },
    [openSelectionTranslationRequest, selectionSession],
  )

  const openFromContextMenu = useCallback(
    (menu: ContextMenuSelection) => {
      openSelectionTranslationRequest(resolveContextMenuRequest(menu), {
        showMissingSelectionToast: true,
      })
    },
    [openSelectionTranslationRequest, resolveContextMenuRequest],
  )

  // Turned off, the button and its key go together, as Speak's and the actions' do, also with
  // the whole toolbar switched off in simple mode. Hidden (from its × menu until the page
  // reloads, on one site or on all of them, or from its options page), the toolbar only stops
  // showing, and the key stays.
  useSelectionShortcuts(
    { translate: translateOn ? selectionToolbar.features.translate.shortcut : undefined },
    (_, session) => {
      const request = resolveShortcutRequest(session)
      if (!request) {
        return false
      }
      openSelectionTranslationRequest(request)
      return true
    },
  )

  useEffect(
    () => selectionSurface.menu.translate(openFromContextMenu),
    [openFromContextMenu, selectionSurface],
  )

  const contextValue = useMemo<SelectionTranslationContextValue>(
    () => ({
      prepareToolbarOpen,
      openToolbarTranslation,
    }),
    [openToolbarTranslation, prepareToolbarOpen],
  )

  return (
    <SelectionTranslationContext value={contextValue}>
      <SelectionPopover.Root
        open={isOpen}
        onOpenChange={handleOpenChange}
        anchor={anchor}
        onAnchorChange={setAnchor}
        actionsRef={popoverActionsRef}
        onReuseRequest={handleReuseRequest}
      >
        {children}
        <SelectionPopover.Content
          key={popoverSessionKey}
          container={shadowWrapper ?? document.body}
          finalFocus={false}
        >
          <SelectionPopover.Header className="border-b">
            <SelectionToolbarTitleContent
              title={i18n.t("action.translation")}
              icon={<TranslateIcon />}
            />
            <div className="flex items-center gap-1">
              <TargetLanguageSelector />
              <SelectionPopover.Pin />
              <SelectionPopover.Close />
            </div>
          </SelectionPopover.Header>

          <SelectionPopover.Body key={`${popoverSessionKey}:${activeSession?.id ?? 0}`}>
            <ReadAloudSourceContext value={readAloudSource}>
              <TranslationContent
                sourceEdit={sourceEdit}
                translatedText={translatedText}
                targetLanguage={translateRequest.language.targetCode}
                isTranslating={isTranslating}
                thinking={thinking}
              />
            </ReadAloudSourceContext>
            <SelectionToolbarErrorAlert error={error} className="-mt-3" />
          </SelectionPopover.Body>
          <SelectionToolbarFooterContent
            start={
              <SelectionToolbarProviderSelect
                providers={translateProviders}
                value={translateRequest.provider?.id ?? ""}
                onChange={handleProviderChange}
              />
            }
            followUp={
              followUpOn
                ? {
                    pending: isTranslating,
                    sessionKey: `${popoverSessionKey}:${activeSession?.id ?? 0}`,
                    getCard: () => ({
                      source: { kind: "translation" },
                      name: i18n.t("action.translation"),
                      targetCode: translateRequest.language.targetCode,
                      selection: selectionText ?? "",
                      answer: !error && translatedText ? translatedText : null,
                      provider:
                        translateProviders.find(
                          (provider) => provider.id === translateRequest.provider?.id,
                        )?.name ?? "",
                    }),
                  }
                : undefined
            }
            paragraphsText={paragraphsText}
            titleText={titleText}
            onRegenerate={handleRegenerate}
            regenerateClassName={
              nextSourceText === null ? undefined : EDITED_SOURCE_REGENERATE_CLASS_NAME
            }
          />
        </SelectionPopover.Content>
      </SelectionPopover.Root>
    </SelectionTranslationContext>
  )
}
