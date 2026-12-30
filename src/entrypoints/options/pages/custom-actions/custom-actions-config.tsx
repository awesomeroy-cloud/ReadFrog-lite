import { useSetAtom, useStore } from "jotai"
import { useEffect } from "react"
import { useLocation, useNavigate } from "react-router"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { isBuiltInActionId } from "@/utils/constants/custom-action"
import { i18n } from "@/utils/i18n"
import { consumeCustomActionDeepLink } from "@/utils/navigation"
import { ConfigItem } from "../../components/config-item"
import { EntityEditorLayout } from "../../components/entity-editor-layout"
import { CustomActionConfigForm } from "./action-config-form"
import { selectedCustomActionIdAtom } from "./atoms"
import { CustomActionCardList } from "./components/action-card-list"

function useCustomActionDeepLink() {
  const store = useStore()
  const setSelectedCustomActionId = useSetAtom(selectedCustomActionIdAtom)
  const { search } = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    const deepLink = consumeCustomActionDeepLink(search)
    if (!deepLink) return

    const { actionId } = deepLink
    if (actionId) {
      const actions = store.get(configFieldsAtomMap.selectionToolbar).customActions
      if (isBuiltInActionId(actionId) || actions.some((action) => action.id === actionId)) {
        void setSelectedCustomActionId(actionId)
      }
    }

    void navigate({ search: deepLink.remainingSearch }, { replace: true })
  }, [search, navigate, store, setSelectedCustomActionId])
}

export function CustomActionsConfig() {
  useCustomActionDeepLink()

  return (
    <ConfigItem
      id="custom-actions"
      orientation="vertical"
      title={i18n.t("options.selectionToolbar.customActions.configTitle")}
      description={i18n.t("options.selectionToolbar.customActions.description")}
    >
      <EntityEditorLayout list={<CustomActionCardList />} editor={<CustomActionConfigForm />} />
    </ConfigItem>
  )
}
