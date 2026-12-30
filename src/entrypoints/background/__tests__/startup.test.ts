import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { browser } from "#imports"
import { sendMessage } from "@/utils/message"
import background from "../index"

// These need what a test doesn't have: IndexedDB and the toolbar.
vi.mock("../db-cleanup")
vi.mock("../mock-data")
vi.mock("../new-user-guide")
vi.mock("../pdf-reader-handoff")

// Firefox for Android has none of these (MDN's compat data).
const MISSING_ON_FIREFOX_ANDROID = ["contextMenus", "identity", "sidePanel", "windows"] as const

describe("background startup", () => {
  // Once for all the tests: a message type takes one listener, so main() can't run again.
  beforeAll(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => Response.json(null)),
    )
    for (const api of MISSING_ON_FIREFOX_ANDROID) {
      vi.spyOn(browser, api, "get").mockReturnValue(undefined as never)
    }
    // The fake browser throws when a listener is added to these.
    for (const event of [
      browser.cookies.onChanged,
      browser.permissions.onAdded,
      browser.runtime.onConnect,
      browser.webNavigation.onCommitted,
    ]) {
      vi.spyOn(event, "addListener").mockReturnValue(undefined)
    }
    background.main()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  afterAll(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    fakeBrowser.reset()
  })

  it("answers backgroundFetch in a browser without context menus", async () => {
    const url = "https://api.example.com/example"
    await expect(sendMessage("backgroundFetch", { url })).resolves.toMatchObject({
      status: 200,
      body: "null",
    })
  })
})
