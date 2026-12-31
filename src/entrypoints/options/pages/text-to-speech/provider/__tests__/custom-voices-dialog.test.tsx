// @vitest-environment jsdom

import type { ReactNode } from "react"
import type { CustomTTSVoiceOption } from "@/types/tts-synthesize"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_TTS_CONFIG } from "@/utils/constants/tts"
import { CustomVoicesDialog } from "../custom-voices-dialog"

const { speech } = vi.hoisted(() => ({
  speech: {
    play: vi.fn<(text: string, config: unknown, options: unknown) => Promise<void>>(),
    stop: vi.fn<() => void>(),
    isFetching: false,
    isPlaying: false,
    error: null as Error | null,
  },
}))

vi.mock("@/hooks/use-text-to-speech", () => ({
  useTextToSpeech: () => ({ ...speech }),
}))

vi.mock("@/components/ui/base-ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? children : null),
  DialogContent: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>,
  DialogDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
}))

const sampleVoices: CustomTTSVoiceOption[] = [
  { id: "eve", name: "Eve", language: "multilingual" },
  { id: "rex-id", name: "Rex Neural", language: "en" },
  { id: "custom-voice", name: "Custom Voice" },
]

function renderDialog(overrides: Partial<React.ComponentProps<typeof CustomVoicesDialog>> = {}) {
  const onOpenChange = vi.fn<(open: boolean) => void>()
  const onRefresh = vi.fn<() => void>()
  const onSelect = vi.fn<(voiceId: string) => void>()

  const view = render(
    <CustomVoicesDialog
      open
      onOpenChange={onOpenChange}
      voices={sampleVoices}
      selectedVoice="eve"
      ttsConfig={DEFAULT_TTS_CONFIG}
      isLoading={false}
      error={null}
      onRefresh={onRefresh}
      onSelect={onSelect}
      {...overrides}
    />,
  )

  return { ...view, onOpenChange, onRefresh, onSelect }
}

describe("CustomVoicesDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    speech.play.mockResolvedValue()
    Object.assign(speech, { isFetching: false, isPlaying: false, error: null })
  })

  it("renders voice name, id when different, language badge, preview button, and select state", () => {
    renderDialog()

    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(screen.getByText("Eve")).toBeInTheDocument()
    expect(screen.queryByText("eve")).not.toBeInTheDocument()
    expect(screen.getByText("Rex Neural")).toBeInTheDocument()
    expect(screen.getByText("rex-id")).toBeInTheDocument()
    expect(screen.getByText("options.tts.provider.voice.dialog.multilingual")).toBeInTheDocument()
    expect(screen.getByText("en")).toBeInTheDocument()
    expect(
      screen.getByText("options.tts.provider.voice.dialog.languageUnknown"),
    ).toBeInTheDocument()

    const eveRow = screen.getByText("Eve").closest("tr")!
    expect(
      within(eveRow).getByRole("button", { name: "options.tts.provider.voice.dialog.selected" }),
    ).toBeInTheDocument()

    const rexRow = screen.getByText("Rex Neural").closest("tr")!
    expect(
      within(rexRow).getByRole("button", { name: "options.tts.provider.voice.dialog.select" }),
    ).toBeInTheDocument()
  })

  it("filters voices by name, id, or language", () => {
    renderDialog()

    const search = screen.getByRole("searchbox")
    fireEvent.change(search, { target: { value: "rex-id" } })

    expect(screen.getByText("Rex Neural")).toBeInTheDocument()
    expect(screen.queryByText("Eve")).not.toBeInTheDocument()
    expect(screen.queryByText("Custom Voice")).not.toBeInTheDocument()

    fireEvent.change(search, { target: { value: "multilingual" } })
    expect(screen.getByText("Eve")).toBeInTheDocument()
    expect(screen.queryByText("Rex Neural")).not.toBeInTheDocument()
  })

  it("previews a voice with forcedVoice and stops when clicked again", () => {
    const view = renderDialog()

    const rexRow = screen.getByText("Rex Neural").closest("tr")!
    fireEvent.click(
      within(rexRow).getByRole("button", { name: "options.tts.provider.preview.button" }),
    )

    expect(speech.play).toHaveBeenCalledExactlyOnceWith(
      "options.tts.provider.preview.sampleText",
      DEFAULT_TTS_CONFIG,
      { forcedVoice: "rex-id" },
    )

    speech.isPlaying = true
    view.rerender(
      <CustomVoicesDialog
        open
        onOpenChange={view.onOpenChange}
        voices={sampleVoices}
        selectedVoice="eve"
        ttsConfig={DEFAULT_TTS_CONFIG}
        isLoading={false}
        error={null}
        onRefresh={view.onRefresh}
        onSelect={view.onSelect}
      />,
    )

    fireEvent.click(
      within(rexRow).getByRole("button", { name: "options.tts.provider.preview.stop" }),
    )
    expect(speech.stop).toHaveBeenCalledOnce()
  })

  it("selects a voice, stops active playback, and closes the dialog", () => {
    const { onSelect, onOpenChange } = renderDialog()

    const rexRow = screen.getByText("Rex Neural").closest("tr")!
    fireEvent.click(
      within(rexRow).getByRole("button", { name: "options.tts.provider.voice.dialog.select" }),
    )

    expect(onSelect).toHaveBeenCalledExactlyOnceWith("rex-id")
    expect(speech.stop).toHaveBeenCalledOnce()
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)
  })

  it("displays fetch error and invokes onRefresh when Retry is clicked", () => {
    const { onRefresh } = renderDialog({
      voices: [],
      error: "HTTP 401: Unauthorized",
    })

    expect(screen.getByText("HTTP 401: Unauthorized")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "options.tts.provider.voice.dialog.retry" }))
    expect(onRefresh).toHaveBeenCalledOnce()
  })

  it("shows preview error inline when play rejects", async () => {
    speech.play.mockRejectedValueOnce(new Error("HTTP 500: TTS failed"))
    renderDialog()

    const eveRow = screen.getByText("Eve").closest("tr")!
    fireEvent.click(
      within(eveRow).getByRole("button", { name: "options.tts.provider.preview.button" }),
    )

    await waitFor(() => {
      expect(screen.getByText("HTTP 500: TTS failed")).toBeInTheDocument()
    })
  })
})
