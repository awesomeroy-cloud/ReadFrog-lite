// @vitest-environment jsdom
import type { Config } from "@/types/config/config"
import type { SidePanelToggleResult } from "@/utils/message"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { atom, createStore, Provider } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { browser } from "#imports"
import { toastManager } from "@/components/ui/base-ui/toast"
import { TooltipProvider } from "@/components/ui/base-ui/tooltip"
import { PopupTiles } from ".."

const mocks = vi.hoisted(() => ({
  sendMessage: vi.fn<(...args: any[]) => Promise<unknown>>(),
}))

vi.mock("@/utils/message", () => ({ sendMessage: mocks.sendMessage }))
vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: { add: vi.fn<(toast: unknown) => string>() },
}))
vi.mock("@/utils/i18n", () => ({ i18n: { t: (key: string) => key } }))
vi.mock("@/hooks/use-feature-on", () => ({ useFeatureOn: () => true }))
vi.mock("@/utils/atoms/config", async () => {
  const jotai = await import("jotai")
  const { DEFAULT_CONFIG } = await import("@/utils/constants/config")
  const configAtom = jotai.atom<Config>(structuredClone(DEFAULT_CONFIG))
  const field = <K extends keyof Config>(key: K) => jotai.atom((get) => get(configAtom)[key])
  return {
    configAtom,
    configFieldsAtomMap: {
      pageTranslation: field("pageTranslation"),
      sidePanel: field("sidePanel"),
      siteControl: field("siteControl"),
      uiLanguage: field("uiLanguage"),
    },
  }
})
const siteBlocked = vi.hoisted(() => ({ value: false }))
vi.mock("../../../atoms/auto-translate", () => ({ isPageTranslatedAtom: atom(false) }))
vi.mock("../../../atoms/ignore", () => ({ isIgnoreTabAtom: atom(false) }))
vi.mock("../../../atoms/site-control", () => ({
  isCurrentSiteInWhitelistAtom: atom(false),
  isCurrentSiteInBlacklistAtom: atom(() => siteBlocked.value),
}))
// Stubbed: these tests are about the tiles, not the switches in the settings drawer.
vi.mock("../../always-translate", () => ({ AlwaysTranslate: () => null }))
vi.mock("../../node-translation-hotkey-selector", () => ({ default: () => null }))
vi.mock("../../site-control-toggle", () => ({ SiteControlToggle: () => null }))

const PANEL = "options.simpleMode.features.sidePanel.title"
const SETTINGS = "popup.translationSettings.title"

function renderTiles(store = createStore()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>
        <TooltipProvider>
          <PopupTiles />
        </TooltipProvider>
      </Provider>
    </QueryClientProvider>,
  )
}

/** The tiles' names, left to right, and how many columns the row has. */
async function tileRow() {
  const row = (await screen.findByRole("button", { name: SETTINGS })).closest(
    ".grid",
  ) as HTMLElement
  const names = [...row.querySelectorAll("button")].map(
    (button) => button.getAttribute("aria-label") ?? button.textContent,
  )
  const columns = Number(/^repeat\((\d+),/.exec(row.style.gridTemplateColumns)?.[1])
  return { names, columns }
}

beforeEach(() => {
  vi.stubEnv("BROWSER", "chrome")
  vi.spyOn(browser.tabs, "query").mockResolvedValue([{ id: 7 }] as any)
  vi.spyOn(browser.windows, "getCurrent").mockResolvedValue({ id: 3 } as any)
  vi.spyOn(window, "close").mockImplementation(() => {})
  mocks.sendMessage.mockResolvedValue(undefined)
})

afterEach(() => {
  siteBlocked.value = false
  vi.unstubAllEnvs()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe("popup tiles", () => {
  it.each(["firefox", "safari"])(
    "has the side panel tile in %s, which shows it in the page",
    async (target) => {
      vi.stubEnv("BROWSER", target)
      renderTiles()

      expect((await tileRow()).names).toEqual([PANEL, SETTINGS])
    },
  )

  it("has no side panel tile in a browser that cannot show one, such as Edge for Android", async () => {
    vi.stubGlobal("navigator", {
      userAgent:
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36 EdgA/158.0.0.0",
    })
    try {
      renderTiles()
      expect((await tileRow()).names).toEqual([SETTINGS])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  describe("side panel", () => {
    /** Clicks the tile once the popup has read its window and tab. */
    async function clickTile() {
      renderTiles()
      const tile = await screen.findByRole("button", { name: PANEL })
      await new Promise((resolve) => setTimeout(resolve, 0))
      fireEvent.click(tile)
    }

    function answerToggle(result: SidePanelToggleResult) {
      mocks.sendMessage.mockImplementation(async (type: string) =>
        type === "toggleSidePanel" ? result : undefined,
      )
    }

    it.each(["opened", "closed"] as const)(
      "asks for the toggle as the click is handled, and closes the popup once the panel has %s",
      async (action) => {
        answerToggle({ ok: true, action })
        await clickTile()

        // Not awaited: Chrome opens its panel only while the click is being handled.
        expect(mocks.sendMessage).toHaveBeenCalledWith("toggleSidePanel", {
          tab: { id: 7, windowId: 3 },
        })
        await waitFor(() => expect(window.close).toHaveBeenCalled())
        expect(toastManager.add).not.toHaveBeenCalled()
      },
    )

    // Chrome's panel shows nothing in an installed web app's window, and Brave's crashes there.
    it("asks for the panel in the page, naming no window, in an installed web app's window", async () => {
      vi.mocked(browser.windows.getCurrent).mockResolvedValue({ id: 3, type: "app" } as any)
      answerToggle({ ok: true, action: "opened" })
      await clickTile()

      expect(mocks.sendMessage).toHaveBeenCalledWith("toggleSidePanel", {
        tab: { id: 7, windowId: undefined },
      })
      await waitFor(() => expect(window.close).toHaveBeenCalled())
    })

    it("stays open and says so where no panel shows, as on a page the browser keeps extensions out of", async () => {
      answerToggle({ ok: false, reason: "toggle-failed" })
      await clickTile()

      await waitFor(() =>
        expect(toastManager.add).toHaveBeenCalledWith({
          type: "info",
          title: "options.floatingButton.sidePanelCannotOpen",
        }),
      )
      expect(window.close).not.toHaveBeenCalled()
    })
  })
})
