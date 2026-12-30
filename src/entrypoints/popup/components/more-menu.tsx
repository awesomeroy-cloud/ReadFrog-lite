import { IconStethoscope } from "@tabler/icons-react"
import { i18n } from "@/utils/i18n"
import { diagnoseCurrentPage } from "../diagnose-page"

export function MoreMenu() {
  return (
    <button
      type="button"
      className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 hover:bg-neutral-300 dark:hover:bg-neutral-700"
      onClick={() => void diagnoseCurrentPage()}
    >
      <IconStethoscope className="size-4" />
      <span className="text-[13px] font-medium">{i18n.t("popup.more.diagnosePage")}</span>
    </button>
  )
}
