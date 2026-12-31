import type { TTSConfig } from "@/types/config/tts"
import type { CustomTTSVoiceOption } from "@/types/tts-synthesize"
import {
  IconCheck,
  IconLoader2,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconRefresh,
} from "@tabler/icons-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { Badge } from "@/components/ui/base-ui/badge"
import { Button } from "@/components/ui/base-ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/base-ui/dialog"
import { Input } from "@/components/ui/base-ui/input"
import { useTextToSpeech } from "@/hooks/use-text-to-speech"
import { i18n } from "@/utils/i18n"

interface CustomVoicesDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  voices: CustomTTSVoiceOption[]
  selectedVoice: string
  ttsConfig: TTSConfig
  isLoading: boolean
  error: string | null
  onRefresh: () => void
  onSelect: (voiceId: string) => void
}

function formatVoiceLanguage(language?: string): string {
  const trimmed = language?.trim()
  if (!trimmed) {
    return i18n.t("options.tts.provider.voice.dialog.languageUnknown")
  }
  if (trimmed.toLowerCase() === "multilingual") {
    return i18n.t("options.tts.provider.voice.dialog.multilingual")
  }
  return trimmed
}

export function CustomVoicesDialog({
  open,
  onOpenChange,
  voices,
  selectedVoice,
  ttsConfig,
  isLoading,
  error,
  onRefresh,
  onSelect,
}: CustomVoicesDialogProps) {
  const { play, stop, isFetching, isPlaying } = useTextToSpeech()
  const [searchQuery, setSearchQuery] = useState("")
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null)
  const [localPreviewError, setLocalPreviewError] = useState<string | null>(null)
  const previewRunIdRef = useRef(0)
  const stopRef = useRef(stop)

  useEffect(() => {
    stopRef.current = stop
  }, [stop])

  useEffect(() => {
    return () => {
      stopRef.current()
    }
  }, [])

  const stopPreview = () => {
    previewRunIdRef.current += 1
    stop()
    setPreviewingVoiceId(null)
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      stopPreview()
      setLocalPreviewError(null)
      setSearchQuery("")
    }
    onOpenChange(nextOpen)
  }

  const filteredVoices = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) return voices
    return voices.filter((voice) => {
      const name = voice.name.toLowerCase()
      const id = voice.id.toLowerCase()
      const language = (voice.language ?? "").toLowerCase()
      return name.includes(query) || id.includes(query) || language.includes(query)
    })
  }, [voices, searchQuery])

  const isPreviewBusy = isFetching || isPlaying

  const handlePreviewVoice = (voiceId: string) => {
    if (previewingVoiceId === voiceId && isPreviewBusy) {
      stopPreview()
      return
    }
    const runId = previewRunIdRef.current + 1
    previewRunIdRef.current = runId
    setPreviewingVoiceId(voiceId)
    setLocalPreviewError(null)
    void play(i18n.t("options.tts.provider.preview.sampleText"), ttsConfig, {
      forcedVoice: voiceId,
    })
      .catch((err: unknown) => {
        if (previewRunIdRef.current !== runId) return
        setLocalPreviewError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (previewRunIdRef.current === runId) {
          setPreviewingVoiceId(null)
        }
      })
  }

  const handleSelectVoice = (voiceId: string) => {
    onSelect(voiceId)
    handleOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{i18n.t("options.tts.provider.voice.dialog.title")}</DialogTitle>
          <DialogDescription>
            {voices.length > 0
              ? i18n.t("options.tts.provider.voice.fetchedCount", [String(voices.length)])
              : i18n.t("options.tts.provider.voice.dialog.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2">
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={i18n.t("options.tts.provider.voice.dialog.searchPlaceholder")}
            className="min-w-0 flex-1"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={isLoading}
            onClick={onRefresh}
          >
            {isLoading ? (
              <IconLoader2 className="size-4 animate-spin" />
            ) : (
              <IconRefresh className="size-4" />
            )}
            {i18n.t("options.tts.provider.voice.dialog.refresh")}
          </Button>
        </div>

        {error && (
          <div className="flex items-start justify-between gap-3 rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <span className="break-all">{error}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              disabled={isLoading}
              onClick={onRefresh}
            >
              {i18n.t("options.tts.provider.voice.dialog.retry")}
            </Button>
          </div>
        )}

        {localPreviewError && (
          <pre className="rounded-md bg-destructive/10 px-3 py-2 text-xs break-all whitespace-pre-wrap text-destructive">
            {localPreviewError}
          </pre>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border">
          {isLoading && voices.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <IconLoader2 className="size-4 animate-spin" />
              <span>{i18n.t("options.tts.provider.voice.fetching")}</span>
            </div>
          ) : !isLoading && filteredVoices.length === 0 && !error ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              {i18n.t("options.tts.provider.voice.dialog.empty")}
            </div>
          ) : (
            <table className="w-full border-collapse text-sm">
              <thead className="sticky top-0 z-10 border-b bg-muted/90 backdrop-blur-xs">
                <tr className="text-left text-xs font-medium text-muted-foreground">
                  <th className="px-3 py-2">
                    {i18n.t("options.tts.provider.voice.dialog.columns.name")}
                  </th>
                  <th className="px-3 py-2">
                    {i18n.t("options.tts.provider.voice.dialog.columns.language")}
                  </th>
                  <th className="px-3 py-2">
                    {i18n.t("options.tts.provider.voice.dialog.columns.preview")}
                  </th>
                  <th className="px-3 py-2 text-right">
                    {i18n.t("options.tts.provider.voice.dialog.columns.action")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredVoices.map((voice) => {
                  const isSelected = selectedVoice === voice.id
                  const isRowPreviewActive = previewingVoiceId === voice.id && isPreviewBusy
                  const showVoiceId = voice.id.toLowerCase() !== voice.name.toLowerCase()

                  return (
                    <tr key={voice.id} className={isSelected ? "bg-muted/40" : undefined}>
                      <td className="px-3 py-2">
                        <div className="font-medium">{voice.name}</div>
                        {showVoiceId && (
                          <div className="font-mono text-xs text-muted-foreground">{voice.id}</div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant="secondary">{formatVoiceLanguage(voice.language)}</Badge>
                      </td>
                      <td className="px-3 py-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handlePreviewVoice(voice.id)}
                        >
                          {isRowPreviewActive ? (
                            isFetching ? (
                              <IconLoader2 className="size-4 animate-spin" />
                            ) : (
                              <IconPlayerStopFilled className="size-4" />
                            )
                          ) : (
                            <IconPlayerPlayFilled className="size-4" />
                          )}
                          {isRowPreviewActive
                            ? i18n.t("options.tts.provider.preview.stop")
                            : i18n.t("options.tts.provider.preview.button")}
                        </Button>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant={isSelected ? "secondary" : "default"}
                          onClick={() => handleSelectVoice(voice.id)}
                        >
                          {isSelected && <IconCheck className="size-4" />}
                          {isSelected
                            ? i18n.t("options.tts.provider.voice.dialog.selected")
                            : i18n.t("options.tts.provider.voice.dialog.select")}
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
