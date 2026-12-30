import { describe, expect, it } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import {
  doesProviderSupportsCapability,
  getProviderIdsForCapability,
  getSelectableProvidersForCapability,
  resolveProviderRefForCapability,
} from "../provider-registry"

describe("capabilities and resolution", () => {
  const providersConfig = DEFAULT_CONFIG.providersConfig

  it("returns null for a missing provider id, which stored configs can hold", () => {
    expect(
      resolveProviderRefForCapability("videoSubtitles", providersConfig, null as unknown as string),
    ).toBeNull()
  })

  it("checks local provider capability support", () => {
    expect(
      doesProviderSupportsCapability(
        "pageTranslation",
        providersConfig,
        "google-translate-default",
      ),
    ).toBe(true)
    expect(
      doesProviderSupportsCapability("customAction", providersConfig, "google-translate-default"),
    ).toBe(false)
    expect(
      doesProviderSupportsCapability("customAction", providersConfig, "read-frog-free-ai"),
    ).toBe(false)
  })

  it("lists only enabled compatible local providers when selecting", () => {
    const ids = getProviderIdsForCapability("customAction", providersConfig)
    expect(ids).not.toContain("google-translate-default")

    const options = getSelectableProvidersForCapability("pageTranslation", providersConfig)
    expect(options.every((option) => option.enabled)).toBe(true)
    expect(options.map((option) => option.id)).toContain("google-translate-default")
  })

  it("resolves a compatible local provider ref", () => {
    const ref = resolveProviderRefForCapability(
      "selectionTranslation",
      providersConfig,
      "google-translate-default",
    )

    expect(ref).toMatchObject({
      kind: "local",
      id: "google-translate-default",
    })
  })
})
