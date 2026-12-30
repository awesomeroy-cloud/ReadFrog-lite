import type { ProviderConfig } from "@read-frog/providers"
import { describe, expect, it } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { getUsableProviderIdsForCapability } from "../provider-availability"
import { canProviderRefGenerateText } from "../provider-ref"

function providerById(id: string): ProviderConfig {
  const provider = DEFAULT_CONFIG.providersConfig.find((item) => item.id === id)
  if (!provider) throw new Error(`Provider "${id}" not found`)
  return provider
}

describe("getUsableProviderIdsForCapability", () => {
  it("returns enabled keyless translate providers", () => {
    const ids = getUsableProviderIdsForCapability("pageTranslation", [
      providerById("google-translate-default"),
    ])

    expect(ids).toEqual(["google-translate-default"])
  })

  it("returns nothing when no usable local provider exists", () => {
    expect(getUsableProviderIdsForCapability("pageTranslation", [])).toEqual([])
  })

  it("skips disabled providers and API providers missing a key", () => {
    const ids = getUsableProviderIdsForCapability("customAction", [
      { ...providerById("openai-default"), enabled: false, apiKey: "sk-test" } as ProviderConfig,
      providerById("openai-default"),
      { ...providerById("deepseek-default"), apiKey: "sk-test" } as ProviderConfig,
    ])

    expect(ids).toEqual(["deepseek-default"])
  })
})

describe("canProviderRefGenerateText", () => {
  it("accepts a local LLM provider", () => {
    const config = providerById("openai-default")
    expect(
      canProviderRefGenerateText({
        kind: "local",
        config,
      }),
    ).toBe(true)
  })

  it("rejects a translate-only provider even though it can run subtitles", () => {
    const config = providerById("google-translate-default")
    expect(
      canProviderRefGenerateText({
        kind: "local",
        config,
      }),
    ).toBe(false)
  })
})
