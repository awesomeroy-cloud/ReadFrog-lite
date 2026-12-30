import type { Config } from "@/types/config/config"
import { isFeatureOn } from "@/utils/features"

export type SidePanelToolId = "chat" | "translate"

export interface SidePanelToolRequest {
  tool: SidePanelToolId
  via: "shortcut" | "follow-up" | "highlights" | "page-question"
}

export interface SidePanelTool {
  id: SidePanelToolId
  icon: string
  label: "sidePanel.tools.chat" | "sidePanel.tools.translate"
}

export const SIDE_PANEL_TOOLS = [
  { id: "chat", icon: "tabler:message-circle", label: "sidePanel.tools.chat" },
  { id: "translate", icon: "tabler:language-hiragana", label: "sidePanel.tools.translate" },
] as const satisfies readonly SidePanelTool[]

export const DEFAULT_SIDE_PANEL_TOOL_ID: SidePanelToolId = "chat"

export function getSidePanelTools(config: Config): SidePanelTool[] {
  return SIDE_PANEL_TOOLS.filter(
    (tool) => tool.id !== "translate" || isFeatureOn(config, "translationHub"),
  )
}
