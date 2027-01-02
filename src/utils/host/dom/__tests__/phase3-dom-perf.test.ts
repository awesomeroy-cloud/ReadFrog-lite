// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { PARAGRAPH_ATTRIBUTE } from "@/utils/constants/dom-labels"
import { cancelSpinnerAnimation, createLightweightSpinner } from "@/utils/host/translate/ui/spinner"
import { batchDOMLayoutFixup } from "../batch-dom"
import { walkAndLabelElement } from "../traversal"

describe("Phase 3 DOM engine performance invariants", () => {
  beforeEach(() => {
    document.body.innerHTML = ""
    vi.restoreAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ""
  })

  it("performs zero interleaved setAttribute writes before getComputedStyle reads during walk", () => {
    const root = document.createElement("div")
    root.innerHTML = Array.from(
      { length: 40 },
      (_, i) => `
        <section class="card">
          <h3>Heading ${i}</h3>
          <p>Paragraph <span>${i}</span> with <a href="#${i}">link</a>.</p>
          <div hidden><p>Hidden ${i}</p></div>
        </section>
      `,
    ).join("")
    document.body.append(root)

    const shadowHost = document.createElement("div")
    root.append(shadowHost)
    const shadow = shadowHost.attachShadow({ mode: "open" })
    const shadowP = document.createElement("p")
    shadowP.textContent = "Shadow paragraph"
    shadow.append(shadowP)

    const events: Array<"read" | "write"> = []
    const origGetCS = window.getComputedStyle.bind(window)
    const getCSSpy = vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
      events.push("read")
      return origGetCS(el, pseudo)
    })

    const origSetAttr = Reflect.get<Element, "setAttribute">(Element.prototype, "setAttribute")
    const setAttrSpy = vi.spyOn(Element.prototype, "setAttribute").mockImplementation(function (
      this: Element,
      name: string,
      value: string,
    ) {
      if (name.startsWith("data-read-frog-")) {
        events.push("write")
      }
      return origSetAttr.call(this, name, value)
    })

    const topLevelParagraphs: HTMLElement[] = []
    const discoveredShadows: ShadowRoot[] = []
    let readyCalled = false

    walkAndLabelElement(root, "walk-p3", structuredClone(DEFAULT_CONFIG), {
      topLevelParagraphs,
      onTopLevelParagraphsReady: () => {
        readyCalled = true
      },
      onShadowRoot: (sr) => discoveredShadows.push(sr),
    })

    const lastReadIdx = events.lastIndexOf("read")
    const firstWriteIdx = events.indexOf("write")

    expect(readyCalled).toBe(true)
    expect(discoveredShadows).toEqual([shadow])
    expect(topLevelParagraphs.length).toBe(81) // 40 h3 + 40 p + 1 shadowP
    expect(topLevelParagraphs).toContain(shadowP)
    expect(lastReadIdx).toBeGreaterThan(-1)
    expect(firstWriteIdx).toBeGreaterThan(lastReadIdx)
    // At most 1 getComputedStyle per visited non-hidden element (plus 1 for each hidden block check)
    expect(getCSSpy.mock.calls.length).toBeLessThanOrEqual(root.querySelectorAll("*").length + 5)
    expect(setAttrSpy.mock.calls.length).toBeGreaterThan(0)
  })

  it("batches concurrent FastDOM layout fixups so all measures run before any apply write", async () => {
    const order: string[] = []

    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        batchDOMLayoutFixup(
          () => {
            order.push(`measure:${i}`)
            return i
          },
          (val) => {
            order.push(`apply:${val}`)
          },
        ),
      ),
    )

    expect(order).toHaveLength(40)
    expect(order.slice(0, 20).every((entry) => entry.startsWith("measure:"))).toBe(true)
    expect(order.slice(20).every((entry) => entry.startsWith("apply:"))).toBe(true)
  })

  it("caches prefers-reduced-motion matchMedia lookup across 100 spinner creations", () => {
    const matchMediaSpy = vi.fn<(...args: any[]) => any>().mockReturnValue({
      matches: false,
      media: "(prefers-reduced-motion: reduce)",
    })
    Object.defineProperty(window, "matchMedia", {
      value: matchMediaSpy,
      configurable: true,
      writable: true,
    })

    const spinners: HTMLElement[] = []
    for (let i = 0; i < 100; i++) {
      spinners.push(createLightweightSpinner(document))
    }

    expect(matchMediaSpy).toHaveBeenCalledTimes(1)
    expect(spinners[0]!.style.borderRightWidth).toBe("1.5px")
    expect(spinners[99]!.style.borderTopColor).toBe("var(--read-frog-muted-foreground)")

    for (const spinner of spinners) cancelSpinnerAnimation(spinner)
  })

  it("enforces includeSelectors when walking document.documentElement and resets scope across ShadowRoot", () => {
    Object.defineProperty(window, "location", {
      value: new URL("https://include-root.example.org/page"),
      writable: true,
    })
    document.body.innerHTML = `
      <article>
        <p id="inside">Inside article</p>
        <div id="shadow-host"></div>
      </article>
      <aside><p id="outside">Outside article</p></aside>
    `
    const shadow = document.getElementById("shadow-host")!.attachShadow({ mode: "open" })
    const shadowOutside = document.createElement("p")
    shadowOutside.id = "shadow-outside"
    shadowOutside.textContent = "Inside shadow without matching article"
    const shadowArticle = document.createElement("article")
    const shadowInside = document.createElement("p")
    shadowInside.id = "shadow-inside"
    shadowInside.textContent = "Inside shadow article"
    shadowArticle.append(shadowInside)
    shadow.append(shadowOutside, shadowArticle)

    const config = structuredClone(DEFAULT_CONFIG)
    config.siteRules = {
      userRules: [
        {
          id: "root-include-rule",
          matches: "include-root.example.org",
          includeSelectors: ["article"],
        },
      ],
      disabledBuiltInRules: [],
    }

    // Walking document.documentElement has parentElement === null; must NOT bypass includeSelectors
    walkAndLabelElement(document.documentElement, "walk-root-include", config)

    expect(document.getElementById("inside")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
    expect(document.getElementById("outside")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
    expect(shadowOutside.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
    expect(shadowInside.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
  })
})
