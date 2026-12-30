import type { ComponentProps } from "react"
import type { Theme } from "@/types/config/theme"
import type { ProviderSelectorOption } from "@/utils/providers/provider-display"
import { isLLMProviderConfig, isPureTranslateProviderConfig } from "@read-frog/providers"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/base-ui/select"
import { i18n } from "@/utils/i18n"
import { cn } from "@/utils/styles/utils"
import { useTheme } from "../providers/theme-provider"
import { ProviderOptionIcon } from "./model-icon"

type ProviderSelectorLabelKey = "translateService.llmModels" | "translateService.normalTranslator"
type ProviderSelectorTriggerSize = ComponentProps<typeof SelectTrigger>["size"]

export interface ProviderSelectorGroup {
  labelKey: ProviderSelectorLabelKey
  providers: ProviderSelectorOption[]
}

interface ProviderSelectorProps {
  providers: ProviderSelectorOption[]
  value: string
  onChange: (id: string) => void
  placeholder?: string
  className?: string
  triggerNameClassName?: string
  triggerSize?: ProviderSelectorTriggerSize
  selectContentProps?: Pick<
    ComponentProps<typeof SelectContent>,
    "container" | "positionerClassName" | "align"
  >
}

export function getProviderSelectorGroups(
  providers: ProviderSelectorOption[],
): ProviderSelectorGroup[] {
  const llmProviders = providers.filter(isLLMProviderConfig)
  const pureTranslateProviders = providers.filter(isPureTranslateProviderConfig)
  const groups: ProviderSelectorGroup[] = [
    { labelKey: "translateService.normalTranslator", providers: pureTranslateProviders },
    { labelKey: "translateService.llmModels", providers: llmProviders },
  ]
  return groups.filter((group) => group.providers.length > 0)
}

export function ProviderOptionContent({
  provider,
  theme,
}: {
  provider: ProviderSelectorOption
  providers?: readonly ProviderSelectorOption[]
  theme: Theme
}) {
  return (
    <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
      <ProviderOptionIcon provider={provider} theme={theme} />
    </div>
  )
}

export function ProviderSelection({
  provider,
  placeholder,
  needsReselect,
  theme,
  nameClassName,
}: {
  provider: ProviderSelectorOption | null | undefined
  providers?: readonly ProviderSelectorOption[]
  placeholder?: string
  needsReselect: boolean
  theme: Theme
  nameClassName?: string
}) {
  if (!provider) {
    return needsReselect ? (
      <span className="truncate text-destructive">{i18n.t("configReference.reselect")}</span>
    ) : (
      placeholder
    )
  }
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5")}>
      <ProviderOptionIcon provider={provider} theme={theme} textClassName={nameClassName} />
    </span>
  )
}

function ProviderSelectValue({
  providers,
  placeholder,
  needsReselect,
  theme,
  triggerNameClassName,
}: {
  providers: readonly ProviderSelectorOption[]
  placeholder?: string
  needsReselect: boolean
  theme: Theme
  triggerNameClassName?: string
}) {
  return (
    <SelectValue placeholder={placeholder} className="min-w-0 overflow-visible!">
      {(provider: ProviderSelectorOption | null) => (
        <ProviderSelection
          provider={provider}
          providers={providers}
          placeholder={placeholder}
          needsReselect={needsReselect}
          theme={theme}
          nameClassName={triggerNameClassName}
        />
      )}
    </SelectValue>
  )
}

export default function ProviderSelector({
  providers,
  value,
  onChange,
  placeholder,
  className,
  triggerNameClassName,
  triggerSize = "default",
  selectContentProps,
}: ProviderSelectorProps) {
  const { theme } = useTheme()
  const currentProvider = providers.find((p) => p.id === value)
  const needsReselect = value !== "" && currentProvider === undefined
  const providerGroups = getProviderSelectorGroups(providers)

  if (providerGroups.length > 1) {
    return (
      <Select<ProviderSelectorOption>
        value={currentProvider}
        onValueChange={(provider) => {
          if (!provider) return
          onChange(provider.id)
        }}
        itemToStringValue={(p) => p.id}
      >
        <SelectTrigger className={className} size={triggerSize}>
          <ProviderSelectValue
            providers={providers}
            placeholder={placeholder}
            needsReselect={needsReselect}
            theme={theme}
            triggerNameClassName={triggerNameClassName}
          />
        </SelectTrigger>
        <SelectContent {...selectContentProps}>
          {providerGroups.map((group) => (
            <SelectGroup key={group.labelKey}>
              <SelectLabel>{i18n.t(group.labelKey)}</SelectLabel>
              {group.providers.map((provider) => (
                <SelectItem key={provider.id} value={provider}>
                  <ProviderOptionContent provider={provider} theme={theme} />
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    )
  }

  return (
    <Select<ProviderSelectorOption>
      value={currentProvider}
      onValueChange={(provider) => {
        if (!provider) return
        onChange(provider.id)
      }}
      itemToStringValue={(p) => p.id}
      disabled={providers.length === 0}
    >
      <SelectTrigger className={className} size={triggerSize}>
        <ProviderSelectValue
          providers={providers}
          placeholder={placeholder}
          needsReselect={needsReselect}
          theme={theme}
          triggerNameClassName={triggerNameClassName}
        />
      </SelectTrigger>
      <SelectContent {...selectContentProps}>
        <SelectGroup>
          {providers.map((provider) => (
            <SelectItem key={provider.id} value={provider}>
              <ProviderOptionContent provider={provider} theme={theme} />
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
