import type { PrimitiveAtom } from "jotai"
import type { ReactNode } from "react"
import type { CustomActionRequest } from "./atoms"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { createContext, use, useMemo, useRef } from "react"
import { Icon } from "@/components/icon"
import { ReadAloudSourceContext } from "@/components/read-aloud-language/use-read-aloud-selection"
import { SelectionPopover } from "@/components/ui/selection-popover"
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
import { configFieldsAtomMap, writeConfigAtom } from "@/utils/atoms/config"
import { getSourceDocumentTitle } from "@/utils/content/document-title"
import { buildCustomActionExecutionPlan } from "@/utils/custom-action-execution"
import { findSelectionToolbarAction, patchSelectionToolbarAction } from "@/utils/custom-actions"
import {
  getSelectableProvidersForCapability,
  resolveProviderRefForCapability,
} from "@/utils/providers/provider-registry"
import { customActionRequestAtom } from "./atoms"
import { CustomActionContent } from "./custom-action-content"
import { CustomActionToolButton } from "./custom-action-tool-button"
import {
  useCustomActionExecution,
  useCustomActionWebPageContext,
} from "./use-custom-action-execution"

function useCustomActionPanelState(
  requestAtom: PrimitiveAtom<CustomActionRequest | null>,
  providerIdOverride: string | undefined,
) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const [request, setRequest] = useAtom(requestAtom)
  const configLanguage = useAtomValue(configFieldsAtomMap.language)
  const requestTargetCode = request?.targetCode
  const language = useMemo(
    () =>
      requestTargetCode ? { ...configLanguage, targetCode: requestTargetCode } : configLanguage,
    [configLanguage, requestTargetCode],
  )
  const selectionToolbarConfig = useAtomValue(configFieldsAtomMap.selectionToolbar)
  const providersConfig = useAtomValue(configFieldsAtomMap.providersConfig)
  const setConfig = useSetAtom(writeConfigAtom)
  const open = request !== null
  const actionId = request?.actionId ?? null
  const cleanSelection = request?.cleanSelection ?? ""

  const action = useMemo(() => {
    const found = actionId && findSelectionToolbarAction(selectionToolbarConfig, actionId)
    return found && found.enabled !== false ? found : null
  }, [actionId, selectionToolbarConfig])
  const provider = useMemo(
    () =>
      action &&
      resolveProviderRefForCapability(
        "customAction",
        providersConfig,
        providerIdOverride ?? action.providerId,
      ),
    [action, providersConfig, providerIdOverride],
  )
  const providers = useMemo(
    () => getSelectableProvidersForCapability("customAction", providersConfig),
    [providersConfig],
  )

  const webPageContext = useCustomActionWebPageContext(
    open,
    request?.sessionKey ?? 0,
    request?.page,
  )
  const { executionContext, error: precheckError } = useMemo(
    () =>
      buildCustomActionExecutionPlan(
        { language, action, provider },
        cleanSelection,
        request?.contextText ?? "",
        webPageContext,
      ),
    [action, cleanSelection, language, provider, request?.contextText, webPageContext],
  )
  const execution = useCustomActionExecution({
    bodyRef,
    executionContext,
    open,
    popoverSessionKey: request?.sessionKey ?? 0,
    rerunNonce: request?.rerunNonce ?? 0,
  })

  const error = execution.error ?? precheckError
  const isRunning = webPageContext === undefined || (executionContext ? execution.isRunning : false)
  const result = executionContext ? execution.result : null
  const sourceEdit = useSourceTextEdit(request?.selectionText ?? null, request)

  if (!request) {
    return null
  }

  return {
    request,
    action,
    providerId: provider?.id ?? "",
    providers,
    bodyRef,
    targetCode: language.targetCode,
    result,
    thinking: executionContext ? execution.thinking : null,
    error,
    isRunning,
    status: isRunning ? ("streaming" as const) : error ? ("error" as const) : ("done" as const),
    sourceEdit,
    titleText: (webPageContext?.webTitle ?? getSourceDocumentTitle()) || null,
    changeProvider: (providerId: string) => {
      void setConfig({
        selectionToolbar: patchSelectionToolbarAction(selectionToolbarConfig, request.actionId, {
          providerId,
        }),
      })
    },
    regenerate: () =>
      setRequest({
        ...request,
        ...(sourceEdit.next === null
          ? {}
          : { selectionText: sourceEdit.next, cleanSelection: sourceEdit.next }),
        rerunNonce: request.rerunNonce + 1,
      }),
  }
}

type CustomActionPanelState = NonNullable<ReturnType<typeof useCustomActionPanelState>>

const PanelContext = createContext<CustomActionPanelState | null>(null)

export function useCustomActionPanel(): CustomActionPanelState {
  const state = use(PanelContext)
  if (!state) {
    throw new Error("useCustomActionPanel must be used inside CustomActionPanel.Root")
  }
  return state
}

function Root({
  children,
  requestAtom = customActionRequestAtom,
  providerId,
}: {
  children: ReactNode
  requestAtom?: PrimitiveAtom<CustomActionRequest | null>
  providerId?: string
}) {
  const state = useCustomActionPanelState(requestAtom, providerId)
  return state && <PanelContext value={state}>{children}</PanelContext>
}

function Header() {
  const { action } = useCustomActionPanel()
  return (
    <SelectionPopover.Header className="border-b">
      <SelectionToolbarTitleContent
        title={action?.name ?? "Custom Action"}
        icon={<Icon icon={action?.icon ?? "tabler:sparkles"} />}
      />
      <div className="flex items-center gap-1">
        <SelectionPopover.Pin />
        <SelectionPopover.Close />
      </div>
    </SelectionPopover.Header>
  )
}

function Answer({ inPopover }: { inPopover: boolean }) {
  const { action, error, request, sourceEdit, status, targetCode, thinking, result } =
    useCustomActionPanel()
  return (
    <>
      <ReadAloudSourceContext value={request.readAloud}>
        <CustomActionContent
          action={action}
          status={status}
          selection={request.cleanSelection}
          targetCode={targetCode}
          sourceEdit={sourceEdit}
          value={result}
          thinking={thinking}
          showSource={inPopover}
          autoplay={inPopover}
        />
      </ReadAloudSourceContext>
      <SelectionToolbarErrorAlert error={error} />
    </>
  )
}

function Body() {
  const { bodyRef, request } = useCustomActionPanel()
  return (
    <SelectionPopover.Body key={`${request.sessionKey}:${request.selectionText}`} ref={bodyRef}>
      <Answer inPopover />
    </SelectionPopover.Body>
  )
}

function Content() {
  const { request } = useCustomActionPanel()
  return (
    <div key={`${request.sessionKey}:${request.selectionText}`}>
      <Answer inPopover={false} />
    </div>
  )
}

function Footer({ children, followUp = false }: { children?: ReactNode; followUp?: boolean }) {
  const {
    action,
    error,
    isRunning,
    providerId,
    providers,
    regenerate,
    request,
    result,
    sourceEdit,
    targetCode,
    titleText,
  } = useCustomActionPanel()
  return (
    <SelectionToolbarFooterContent
      start={children}
      followUp={
        followUp
          ? {
              pending: isRunning,
              sessionKey: `${request.sessionKey}:${request.selectionText}`,
              getCard: () => ({
                source: { kind: "action", actionId: request.actionId },
                name: action?.name ?? "",
                ...(action?.icon && { icon: action.icon }),
                targetCode,
                selection: request.cleanSelection,
                answer: !error && result ? result : null,
                provider: providers.find((provider) => provider.id === providerId)?.name ?? "",
              }),
            }
          : undefined
      }
      paragraphsText={request.contextText}
      titleText={titleText}
      onRegenerate={regenerate}
      regenerateClassName={
        sourceEdit.next === null ? undefined : EDITED_SOURCE_REGENERATE_CLASS_NAME
      }
    >
      {action && <CustomActionToolButton action={action} />}
    </SelectionToolbarFooterContent>
  )
}

function ProviderSelect() {
  const { changeProvider, providerId, providers } = useCustomActionPanel()
  return (
    <SelectionToolbarProviderSelect
      providers={providers}
      value={providerId}
      onChange={changeProvider}
    />
  )
}

export const CustomActionPanel = { Root, Header, Body, Content, Footer, ProviderSelect }
