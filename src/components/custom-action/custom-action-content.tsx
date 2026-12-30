import type { LanguageTag } from "@read-frog/definitions"
import type { LayoutStatus } from "@read-frog/layout-engine/contract"
import type { SourceTextEdit } from "@/components/ui/selection-popover/source-text-edit"
import type { ThinkingSnapshot } from "@/types/background-stream"
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import { IconAlertTriangle } from "@tabler/icons-react"
import { use, useMemo, useState } from "react"
import { CustomActionLayoutView } from "@/components/layout-host/custom-action-layout-view"
import { ThemeContext } from "@/components/providers/theme-provider"
import { Thinking } from "@/components/thinking"
import { EditableSelectionSource } from "@/components/ui/selection-popover/source-text-edit"
import { i18n } from "@/utils/i18n"
import { resolveActionLayout } from "@/utils/layout-host/resolve"

interface CustomActionContentProps {
  action: SelectionToolbarCustomAction | null
  status: LayoutStatus
  selection: string
  targetCode: LanguageTag
  sourceEdit: SourceTextEdit
  value: Record<string, unknown> | null
  thinking: ThinkingSnapshot | null
  showSource?: boolean
  autoplay?: boolean
}

export function CustomActionContent({
  action,
  status,
  selection,
  targetCode,
  sourceEdit,
  value,
  thinking,
  showSource = true,
  autoplay = true,
}: CustomActionContentProps) {
  const theme = use(ThemeContext)?.theme ?? "light"
  const layoutSource = useMemo(() => (action ? resolveActionLayout(action) : null), [action])
  const showLayout =
    action !== null && layoutSource !== null && (value !== null || status === "streaming")
  const [layoutFellBack, setLayoutFellBack] = useState(false)

  return (
    <div className="p-4">
      {showSource && (
        <EditableSelectionSource edit={sourceEdit} emptyPlaceholder="—" separatorClassName="mb-4" />
      )}
      <div className="space-y-4">
        <div className="space-y-2">
          {thinking && <Thinking status={thinking.status} content={thinking.text} />}
          {showLayout && (
            <CustomActionLayoutView
              source={layoutSource}
              outputSchema={action.outputSchema}
              value={value}
              selection={selection}
              targetCode={targetCode}
              status={status}
              theme={theme}
              autoplay={autoplay}
              onRenderInfo={(info) => setLayoutFellBack(info.fellBack)}
            />
          )}
          {showLayout && layoutFellBack && (
            <p
              role="status"
              className="flex items-start gap-1.5 text-xs text-muted-foreground"
              data-slot="custom-action-layout-fallback-note"
            >
              <IconAlertTriangle className="mt-px size-3.5 shrink-0" />
              <span className="min-w-0 break-words">
                {i18n.t("action.customActionLayoutFallback")}
              </span>
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
