import type { ProviderConfig } from "@read-frog/providers"
import type { Config } from "@/types/config/config"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  getAPIProvidersConfig,
  getPureAPIProvidersConfig,
  getTranslateProvidersConfig,
} from "@/utils/config/helpers"
import {
  isRemovedProviderType,
  resolveProviderRefForCapability,
} from "@/utils/providers/provider-registry"
import { BatchCountMismatchError } from "@/utils/request/batch-queue"
import {
  executeMachineBatchTranslate,
  getMachineBatchLimits,
  isNativeBatchMachineProvider,
} from "../machine-batch"

const mocks = vi.hoisted(() => ({
  microsoftTranslate: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@read-frog/providers/translate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@read-frog/providers/translate")>()),
  microsoftTranslate: mocks.microsoftTranslate,
}))

const langConfig: Config["language"] = {
  sourceCode: "en",
  targetCode: "zh-Hans",
  level: "intermediate",
}

const googleProvider: ProviderConfig = {
  id: "google-default",
  name: "Google Translate",
  provider: "google-translate",
  enabled: true,
}

const microsoftProvider: ProviderConfig = {
  id: "ms-default",
  name: "Microsoft Translate",
  provider: "microsoft-translate",
  enabled: true,
}

function mockJsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: new Headers({ "Content-Type": "application/json" }),
    json: async () => data,
    text: async () => JSON.stringify(data),
  } as Response
}

describe("executeMachineBatchTranslate", () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it("identifies native batch machine providers and their limits", () => {
    expect(isNativeBatchMachineProvider(googleProvider)).toBe(true)
    expect(isNativeBatchMachineProvider(microsoftProvider)).toBe(true)
    expect(getMachineBatchLimits(googleProvider).maxItemsPerBatch).toBe(30)
    expect(getMachineBatchLimits(microsoftProvider).maxItemsPerBatch).toBe(50)
  })

  it("batches multiple paragraphs into a single Google translateHtml HTTP POST", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(mockJsonResponse([["你好世界", "第二段 &amp; 保留"]]))
    globalThis.fetch = fetchMock

    const results = await executeMachineBatchTranslate(
      ["Hello world", "   ", "Second paragraph & preserved"],
      langConfig,
      googleProvider,
    )

    expect(fetchMock).toHaveBeenCalledOnce()
    const rawBody = fetchMock.mock.calls[0]![1]?.body
    expect(typeof rawBody).toBe("string")
    const body = JSON.parse(rawBody as string)
    expect(body[0][0]).toEqual(["Hello world", "Second paragraph &amp; preserved"])
    expect(results).toEqual(["你好世界", "", "第二段 & 保留"])
  })

  it("throws BatchCountMismatchError when Google returns wrong item count", async () => {
    globalThis.fetch = vi.fn<typeof fetch>().mockResolvedValue(mockJsonResponse([["only one"]]))

    await expect(
      executeMachineBatchTranslate(["one", "two"], langConfig, googleProvider),
    ).rejects.toBeInstanceOf(BatchCountMismatchError)
  })

  it("batches multiple paragraphs into a single Microsoft array call", async () => {
    mocks.microsoftTranslate.mockResolvedValue(["第一句", "第二句"])

    const results = await executeMachineBatchTranslate(
      ["First sentence", "Second sentence"],
      langConfig,
      microsoftProvider,
    )

    expect(mocks.microsoftTranslate).toHaveBeenCalledOnce()
    expect(mocks.microsoftTranslate).toHaveBeenCalledWith(
      ["First sentence", "Second sentence"],
      "en",
      "zh",
      expect.objectContaining({ textFormat: undefined }),
    )
    expect(results).toEqual(["第一句", "第二句"])
  })

  it("excludes removed DeepL and DeepLX providers from capability resolution and config helpers", () => {
    const removedProviders: ProviderConfig[] = [
      { id: "deepl-1", name: "DeepL", provider: "deepl", enabled: true, apiKey: "k" },
      {
        id: "deeplx-1",
        name: "DeepLX",
        provider: "deeplx",
        enabled: true,
        baseURL: "https://deeplx.example",
      },
      googleProvider,
    ]
    expect(isRemovedProviderType("deepl")).toBe(true)
    expect(isRemovedProviderType("deeplx")).toBe(true)
    expect(getAPIProvidersConfig(removedProviders)).toEqual([])
    expect(getPureAPIProvidersConfig(removedProviders)).toEqual([])
    expect(getTranslateProvidersConfig(removedProviders)).toEqual([googleProvider])
    expect(
      resolveProviderRefForCapability("pageTranslation", removedProviders, "deepl-1"),
    ).toBeNull()
    expect(
      resolveProviderRefForCapability("pageTranslation", removedProviders, "deeplx-1"),
    ).toBeNull()
  })
})
