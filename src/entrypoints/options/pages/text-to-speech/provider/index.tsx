import type { CustomTTSProvider, TTSProvider } from "@/types/config/tts"
import type { CustomTTSVoiceOption } from "@/types/tts-synthesize"
import type { I18nKey } from "@/utils/i18n"
import { isLLMProviderConfig } from "@read-frog/providers"
import {
  IconLoader2,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconRefresh,
} from "@tabler/icons-react"
import { useAtom, useAtomValue } from "jotai"
import { useRef, useState } from "react"
import { Button } from "@/components/ui/base-ui/button"
import { Input } from "@/components/ui/base-ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/base-ui/select"
import { useTextToSpeech } from "@/hooks/use-text-to-speech"
import {
  TTS_PRESET_VOICES,
  TTS_PROVIDER_DEFAULTS,
  TTS_PROVIDERS,
  TTS_RECOMMENDED_MODELS,
} from "@/types/config/tts"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { normalizeTtsBaseUrl } from "@/utils/server/custom-tts/synthesize"
import { ConfigItem } from "../../../components/config-item"
import { ConfigSection } from "../../../components/config-section"
import { CustomVoicesDialog } from "./custom-voices-dialog"

const MANUAL_KEY_VALUE = "__manual__"

const PROVIDER_LABEL_KEYS = {
  edge: "options.tts.provider.options.edge",
  gemini: "options.tts.provider.options.gemini",
  grok: "options.tts.provider.options.grok",
  openai: "options.tts.provider.options.openai",
} as const satisfies Record<TTSProvider, I18nKey>

function isKnownDefaultBaseUrl(value: string): boolean {
  const trimmed = value.trim().replace(/\/+$/, "")
  return (
    !trimmed ||
    Object.values(TTS_PROVIDER_DEFAULTS).some((defaults) => defaults.baseURL === trimmed)
  )
}

function isKnownDefaultModel(value: string): boolean {
  const trimmed = value.trim()
  return (
    !trimmed || Object.values(TTS_RECOMMENDED_MODELS).some((models) => models.includes(trimmed))
  )
}

function isKnownDefaultVoice(value: string): boolean {
  const trimmed = value.trim()
  return !trimmed || Object.values(TTS_PRESET_VOICES).some((voices) => voices.includes(trimmed))
}

export function ProviderSection() {
  const [ttsConfig, setTtsConfig] = useAtom(configFieldsAtomMap.tts)
  const providersConfig = useAtomValue(configFieldsAtomMap.providersConfig)
  const { play, stop, isFetching, isPlaying, error: previewError } = useTextToSpeech()
  const [remoteVoices, setRemoteVoices] = useState<CustomTTSVoiceOption[]>([])
  const [voicesError, setVoicesError] = useState<string | null>(null)
  const [isLoadingVoices, setIsLoadingVoices] = useState(false)
  const [isVoicesDialogOpen, setIsVoicesDialogOpen] = useState(false)
  const lastFetchKeyRef = useRef<string | null>(null)

  const llmProviders = providersConfig.filter(isLLMProviderConfig)
  const reusedProvider = ttsConfig.custom.reuseProviderId
    ? llmProviders.find((item) => item.id === ttsConfig.custom.reuseProviderId)
    : undefined

  const updateCustom = (patch: Partial<typeof ttsConfig.custom>) => {
    void setTtsConfig({ custom: { ...ttsConfig.custom, ...patch } })
  }

  const handleProviderChange = (next: TTSProvider) => {
    setRemoteVoices([])
    setVoicesError(null)
    lastFetchKeyRef.current = null
    setIsVoicesDialogOpen(false)
    if (next === "edge") {
      void setTtsConfig({ provider: next })
      return
    }
    const defaults = TTS_PROVIDER_DEFAULTS[next]
    void setTtsConfig({
      provider: next,
      custom: {
        ...ttsConfig.custom,
        baseURL: isKnownDefaultBaseUrl(ttsConfig.custom.baseURL)
          ? defaults.baseURL
          : ttsConfig.custom.baseURL,
        model: isKnownDefaultModel(ttsConfig.custom.model)
          ? defaults.model
          : ttsConfig.custom.model,
        voice: isKnownDefaultVoice(ttsConfig.custom.voice)
          ? defaults.voice
          : ttsConfig.custom.voice,
      },
    })
  }

  const customProvider: CustomTTSProvider | null =
    ttsConfig.provider === "edge" ? null : ttsConfig.provider

  const currentFetchKey = customProvider
    ? [
        customProvider,
        normalizeTtsBaseUrl(ttsConfig.custom.baseURL, customProvider),
        reusedProvider?.apiKey?.trim() || ttsConfig.custom.apiKey.trim(),
        ttsConfig.custom.model || TTS_PROVIDER_DEFAULTS[customProvider].model,
      ].join("|")
    : null

  const handleFetchVoices = async () => {
    if (!customProvider) return
    const apiKey = reusedProvider?.apiKey?.trim() || ttsConfig.custom.apiKey.trim()
    const baseURL = normalizeTtsBaseUrl(ttsConfig.custom.baseURL, customProvider)
    const model = ttsConfig.custom.model || TTS_PROVIDER_DEFAULTS[customProvider].model
    const fetchKey = [customProvider, baseURL, apiKey, model].join("|")
    setIsLoadingVoices(true)
    setVoicesError(null)
    try {
      const result = await sendMessage("ttsListCustomVoices", {
        provider: customProvider,
        baseURL,
        apiKey,
        model,
      })
      if (!result.ok) {
        setVoicesError(result.error.message)
        return
      }
      setRemoteVoices(result.voices)
      lastFetchKeyRef.current = fetchKey
    } catch (error) {
      setVoicesError(error instanceof Error ? error.message : String(error))
    } finally {
      setIsLoadingVoices(false)
    }
  }

  const isPreviewActive = isFetching || isPlaying
  const handlePreview = () => {
    if (isPreviewActive) {
      stop()
      return
    }
    void play(i18n.t("options.tts.provider.preview.sampleText"), ttsConfig).catch(() => {})
  }

  const handleOpenVoicesDialog = () => {
    if (isPreviewActive) {
      stop()
    }
    setIsVoicesDialogOpen(true)
    if (remoteVoices.length === 0 || lastFetchKeyRef.current !== currentFetchKey) {
      void handleFetchVoices()
    }
  }

  const voiceSuggestions = customProvider
    ? remoteVoices.length > 0
      ? remoteVoices
      : TTS_PRESET_VOICES[customProvider].map((id) => ({ id, name: id }))
    : []

  return (
    <ConfigSection id="tts-provider" title={i18n.t("options.tts.provider.title")}>
      <ConfigItem
        id="tts-provider-select"
        title={i18n.t("options.tts.provider.select.title")}
        description={i18n.t("options.tts.provider.select.description")}
      >
        <Select
          value={ttsConfig.provider}
          onValueChange={(value) => {
            if (value) handleProviderChange(value)
          }}
        >
          <SelectTrigger className="w-64 shrink-0">
            <SelectValue>{i18n.t(PROVIDER_LABEL_KEYS[ttsConfig.provider])}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {TTS_PROVIDERS.map((provider) => (
                <SelectItem key={provider} value={provider}>
                  {i18n.t(PROVIDER_LABEL_KEYS[provider])}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </ConfigItem>

      {customProvider && (
        <>
          <ConfigItem
            id="tts-reuse-provider"
            title={i18n.t("options.tts.provider.reuse.title")}
            description={i18n.t("options.tts.provider.reuse.description")}
          >
            <Select
              value={ttsConfig.custom.reuseProviderId ?? MANUAL_KEY_VALUE}
              onValueChange={(value) => {
                updateCustom({
                  reuseProviderId: !value || value === MANUAL_KEY_VALUE ? null : value,
                })
              }}
            >
              <SelectTrigger className="w-64 shrink-0">
                <SelectValue>
                  {reusedProvider
                    ? reusedProvider.name
                    : i18n.t("options.tts.provider.reuse.manual")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value={MANUAL_KEY_VALUE}>
                    {i18n.t("options.tts.provider.reuse.manual")}
                  </SelectItem>
                  {llmProviders.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </ConfigItem>

          <ConfigItem
            id="tts-base-url"
            title={i18n.t("options.tts.provider.baseUrl.title")}
            description={i18n.t("options.tts.provider.baseUrl.description")}
          >
            <Input
              className="w-80 shrink-0"
              type="url"
              placeholder={TTS_PROVIDER_DEFAULTS[customProvider].baseURL}
              value={ttsConfig.custom.baseURL}
              onChange={(e) => updateCustom({ baseURL: e.target.value })}
              onBlur={(e) => updateCustom({ baseURL: e.target.value.trim().replace(/\/+$/, "") })}
            />
          </ConfigItem>

          <ConfigItem
            id="tts-api-key"
            title={i18n.t("options.tts.provider.apiKey.title")}
            description={
              reusedProvider
                ? i18n.t("options.tts.provider.apiKey.reusingHint", [reusedProvider.name])
                : i18n.t("options.tts.provider.apiKey.description")
            }
          >
            <Input
              className="w-80 shrink-0"
              type="password"
              disabled={!!reusedProvider}
              placeholder={
                reusedProvider
                  ? reusedProvider.name
                  : i18n.t("options.tts.provider.apiKey.placeholder")
              }
              value={reusedProvider ? "" : ttsConfig.custom.apiKey}
              onChange={(e) => updateCustom({ apiKey: e.target.value })}
            />
          </ConfigItem>

          {customProvider !== "grok" && (
            <ConfigItem
              id="tts-model"
              title={i18n.t("options.tts.provider.model.title")}
              description={i18n.t("options.tts.provider.model.description")}
            >
              <div className="flex w-80 shrink-0 flex-col gap-1.5">
                <Input
                  list={`tts-models-${customProvider}`}
                  placeholder={TTS_PROVIDER_DEFAULTS[customProvider].model}
                  value={ttsConfig.custom.model}
                  onChange={(e) => updateCustom({ model: e.target.value })}
                />
                <datalist id={`tts-models-${customProvider}`}>
                  {TTS_RECOMMENDED_MODELS[customProvider].map((modelId) => (
                    <option key={modelId} value={modelId} />
                  ))}
                </datalist>
              </div>
            </ConfigItem>
          )}

          <ConfigItem
            id="tts-custom-voice"
            title={i18n.t("options.tts.provider.voice.title")}
            description={i18n.t("options.tts.provider.voice.description")}
          >
            <div className="flex w-80 shrink-0 flex-col gap-1.5">
              <div className="flex gap-2">
                <Input
                  list={`tts-voices-${customProvider}`}
                  placeholder={TTS_PROVIDER_DEFAULTS[customProvider].voice}
                  value={ttsConfig.custom.voice}
                  onChange={(e) => updateCustom({ voice: e.target.value })}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  onClick={handleOpenVoicesDialog}
                >
                  {isLoadingVoices ? (
                    <IconLoader2 className="size-4 animate-spin" />
                  ) : (
                    <IconRefresh className="size-4" />
                  )}
                  {isLoadingVoices
                    ? i18n.t("options.tts.provider.voice.fetching")
                    : i18n.t("options.tts.provider.voice.fetchButton")}
                </Button>
              </div>
              <datalist id={`tts-voices-${customProvider}`}>
                {voiceSuggestions.map((voice) => (
                  <option key={voice.id} value={voice.id}>
                    {voice.name}
                  </option>
                ))}
              </datalist>
              {remoteVoices.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {i18n.t("options.tts.provider.voice.fetchedCount", [String(remoteVoices.length)])}
                </p>
              )}
            </div>
          </ConfigItem>

          <CustomVoicesDialog
            open={isVoicesDialogOpen}
            onOpenChange={setIsVoicesDialogOpen}
            voices={remoteVoices}
            selectedVoice={
              ttsConfig.custom.voice.trim() || TTS_PROVIDER_DEFAULTS[customProvider].voice
            }
            ttsConfig={ttsConfig}
            isLoading={isLoadingVoices}
            error={voicesError}
            onRefresh={() => void handleFetchVoices()}
            onSelect={(voiceId) => updateCustom({ voice: voiceId })}
          />

          <ConfigItem
            id="tts-custom-preview"
            title={i18n.t("options.tts.provider.preview.title")}
            description={i18n.t("options.tts.provider.preview.description")}
          >
            <div className="flex w-80 shrink-0 flex-col items-end gap-2">
              <Button type="button" variant="outline" onClick={handlePreview}>
                {isFetching ? (
                  <IconLoader2 className="size-4 animate-spin" />
                ) : isPlaying ? (
                  <IconPlayerStopFilled className="size-4" />
                ) : (
                  <IconPlayerPlayFilled className="size-4" />
                )}
                {isPreviewActive
                  ? i18n.t("options.tts.provider.preview.stop")
                  : i18n.t("options.tts.provider.preview.button")}
              </Button>
              {previewError && (
                <pre className="w-full rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs break-all whitespace-pre-wrap text-destructive">
                  {previewError.message}
                </pre>
              )}
            </div>
          </ConfigItem>
        </>
      )}
    </ConfigSection>
  )
}
