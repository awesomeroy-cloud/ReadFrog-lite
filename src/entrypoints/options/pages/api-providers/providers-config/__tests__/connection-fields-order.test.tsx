// @vitest-environment jsdom

import type { APIProviderConfig } from "@read-frog/providers"
import { isAPIProviderConfig } from "@read-frog/providers"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { describe, expect, it } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { AutosaveBoundary } from "@/components/form/autosave-navigation"
import { toAutosaveSession } from "@/components/form/use-autosave"
import { ThemeProvider } from "@/components/providers/theme-provider"
import { configAtom } from "@/utils/atoms/config"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import { CustomProviderEditor, ProviderEditor, useProviderForm } from "../provider-editor"

function ConnectionFieldsHarness({ providerConfig }: { providerConfig: APIProviderConfig }) {
  const { form, autosave } = useProviderForm(providerConfig, async () => {})
  return (
    <AutosaveBoundary session={toAutosaveSession(autosave)}>
      <CustomProviderEditor.Provider
        providerConfig={providerConfig}
        form={form}
        duplicate={async () => {}}
        delete={async () => {}}
      >
        <ProviderEditor.Form>
          <ProviderEditor.ConnectionFields />
        </ProviderEditor.Form>
      </CustomProviderEditor.Provider>
    </AutosaveBoundary>
  )
}

describe("ProviderEditor.ConnectionFields", () => {
  it("renders Base URL before API Key in DOM order", async () => {
    const config = structuredClone(DEFAULT_CONFIG)
    const openai = config.providersConfig.find((provider) => provider.id === "openai-default")
    if (!openai || !isAPIProviderConfig(openai)) {
      throw new Error("Expected the default OpenAI provider")
    }

    await fakeBrowser.storage.local.set({ [CONFIG_STORAGE_KEY]: config })
    const store = createStore()
    store.set(configAtom, config)

    const queryClient = new QueryClient()

    render(
      <QueryClientProvider client={queryClient}>
        <Provider store={store}>
          <ThemeProvider forcedTheme="light">
            <ConnectionFieldsHarness providerConfig={openai} />
          </ThemeProvider>
        </Provider>
      </QueryClientProvider>,
    )

    const baseUrlInput = screen.getByLabelText(/options\.apiProviders\.form\.fields\.baseURL/)
    const apiKeyInput = screen.getByLabelText("API Key")

    expect(
      baseUrlInput.compareDocumentPosition(apiKeyInput) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })
})
