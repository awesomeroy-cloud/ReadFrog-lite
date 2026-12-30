// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { MemoryRouter, useLocation } from "react-router"
import { describe, expect, it, vi } from "vitest"
import App from "../app"

function LocationProbe({ page }: { page: string }) {
  const location = useLocation()
  return <div data-testid="page">{`${page} ${location.pathname}${location.search}`}</div>
}

vi.mock("../pages/preference", () => ({
  PreferencePage: () => <LocationProbe page="preference" />,
}))
vi.mock("../pages/shortcuts", () => ({
  ShortcutsPage: () => <LocationProbe page="shortcuts" />,
}))
vi.mock("../pages/preference/config/manual-sync", () => ({
  ManualSyncPage: () => <LocationProbe page="manual-sync" />,
}))

function renderAt(entry: string) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <App />
    </MemoryRouter>,
  )
}

describe("options sections that moved off Preferences", () => {
  it("sends an old google-drive-sync link to the Manual sync page", async () => {
    renderAt("/preference?section=google-drive-sync")

    expect((await screen.findByTestId("page")).textContent).toBe(
      "manual-sync /preference/manual-sync?section=google-drive-sync",
    )
  })

  for (const sectionId of ["beta-experience", "toString", "constructor", "__proto__"]) {
    it(`keeps Preferences for section=${sectionId}`, async () => {
      renderAt(`/preference?section=${sectionId}`)

      expect((await screen.findByTestId("page")).textContent).toBe(
        `preference /preference?section=${sectionId}`,
      )
    })
  }
})

describe("the Shortcuts page, which moved into Preferences", () => {
  for (const [entry, landsOn] of [
    ["/shortcuts", "/preference/shortcuts"],
    [
      "/shortcuts?section=input-translation-hotkey",
      "/preference/shortcuts?section=input-translation-hotkey",
    ],
  ] as const) {
    it(`sends an old link (${entry}) to its new place`, async () => {
      renderAt(entry)

      expect((await screen.findByTestId("page")).textContent).toBe(`shortcuts ${landsOn}`)
    })
  }
})
