import type { APIProviderTypes } from "@read-frog/providers"
import type { FeatureId } from "./features"
import { browser } from "#imports"
import { isInPageFrame } from "./in-page-frame"
import { sendMessage } from "./message"

export interface OpenOptionsPageOptions {
  route?: `/${string}`
}

/** Names the options section a link wants scrolled into view. */
export const SECTION_QUERY_PARAM = "section"

/** The `id` on the Provider Config item, so `?section=` can scroll to it. */
export const PROVIDER_CONFIG_SECTION_ID = "provider-config"

/** Names the provider Provider Config should open once it is scrolled into view. */
export const PROVIDER_QUERY_PARAM = "provider"

/**
 * Names the provider *type* Provider Config should open, for links written by someone who cannot
 * know the id — an external site pointing at "your OpenAI provider". The first provider of that
 * type wins, and one is created when there is none.
 */
export const PROVIDER_TYPE_QUERY_PARAM = "providerType"

/** Names the field Provider Config should draw attention to once the provider is open. */
export const HIGHLIGHT_QUERY_PARAM = "highlight"

export const API_KEY_HIGHLIGHT_VALUE = "apiKey"

export interface ProviderConfigRouteOptions {
  /** Flash a ring around the API key input — for links whose whole point is that field. */
  highlightApiKey?: boolean
}

function buildProviderConfigRouteFrom(
  params: URLSearchParams,
  options?: ProviderConfigRouteOptions,
): `/${string}` {
  if (options?.highlightApiKey) {
    params.set(HIGHLIGHT_QUERY_PARAM, API_KEY_HIGHLIGHT_VALUE)
  }
  return `/api-providers?${params.toString()}`
}

/**
 * Route to Provider Config with one provider already selected — where a "set your API key"
 * prompt should send the user, so the field they need to fill in is already on screen.
 */
export function buildProviderConfigRoute(
  providerId: string,
  options?: ProviderConfigRouteOptions,
): `/${string}` {
  const params = new URLSearchParams({
    [SECTION_QUERY_PARAM]: PROVIDER_CONFIG_SECTION_ID,
    [PROVIDER_QUERY_PARAM]: providerId,
  })
  return buildProviderConfigRouteFrom(params, options)
}

/** The same destination addressed by provider type rather than by id. */
export function buildProviderTypeConfigRoute(
  providerType: APIProviderTypes,
  options?: ProviderConfigRouteOptions,
): `/${string}` {
  const params = new URLSearchParams({
    [SECTION_QUERY_PARAM]: PROVIDER_CONFIG_SECTION_ID,
    [PROVIDER_TYPE_QUERY_PARAM]: providerType,
  })
  return buildProviderConfigRouteFrom(params, options)
}

export function getRequestedProviderId(search: string): string | null {
  const providerId = new URLSearchParams(search).get(PROVIDER_QUERY_PARAM)?.trim()
  return providerId ? providerId : null
}

/**
 * Left as a plain string for the caller to validate against `isAPIProvider`: this module is
 * imported by the background and by content scripts, and only the reader needs the provider table.
 */
export function getRequestedProviderType(search: string): string | null {
  const providerType = new URLSearchParams(search).get(PROVIDER_TYPE_QUERY_PARAM)?.trim()
  return providerType ? providerType : null
}

export function shouldHighlightApiKey(search: string): boolean {
  return new URLSearchParams(search).get(HIGHLIGHT_QUERY_PARAM) === API_KEY_HIGHLIGHT_VALUE
}

export const CUSTOM_ACTION_EDITOR_TABS = ["config"] as const

export type CustomActionEditorTab = (typeof CUSTOM_ACTION_EDITOR_TABS)[number]

export const CUSTOM_ACTION_ID_QUERY_PARAM = "actionId"
export const CUSTOM_ACTION_TAB_QUERY_PARAM = "tab"
export const CUSTOM_ACTION_ADD_QUERY_PARAM = "addAction"
export const CUSTOM_ACTION_LAYOUT_SECTION_ID = "custom-actions-layout"

export interface CustomActionOptionsRouteOptions {
  tab?: CustomActionEditorTab
  full?: boolean
}

export function buildCustomActionOptionsRoute(
  actionId: string,
  options?: CustomActionOptionsRouteOptions & { full?: false },
): `/${string}`
export function buildCustomActionOptionsRoute(
  actionId: string,
  options: CustomActionOptionsRouteOptions & { full: true },
): `/options.html#/${string}`
export function buildCustomActionOptionsRoute(
  actionId: string,
  options?: CustomActionOptionsRouteOptions,
): `/${string}` {
  const id = encodeURIComponent(actionId)
  let route: `/${string}` = `/custom-actions?${CUSTOM_ACTION_ID_QUERY_PARAM}=${id}`
  if (options?.tab) {
    route = `${route}&${CUSTOM_ACTION_TAB_QUERY_PARAM}=${options.tab}`
  }
  return options?.full ? `/options.html#${route}` : route
}

export function buildAddCustomActionOptionsRoute(): `/${string}` {
  return `/custom-actions?${CUSTOM_ACTION_ADD_QUERY_PARAM}=1`
}

export const SIMPLE_MODE_PATH = "/advanced/simple-mode"
export const SIMPLE_MODE_SECTION_ID = "simple-mode"

export function getSimpleModeRowId(id: FeatureId): string {
  return `simple-mode-${id.replaceAll(".", "-")}`
}

export function buildSimpleModeRowRoute(id: FeatureId): `/${string}` {
  const params = new URLSearchParams({ [SECTION_QUERY_PARAM]: getSimpleModeRowId(id) })
  return `${SIMPLE_MODE_PATH}?${params.toString()}`
}

function parseCustomActionEditorTab(value: string | null): CustomActionEditorTab | null {
  const tab = value?.trim()
  if (!tab) return null
  return CUSTOM_ACTION_EDITOR_TABS.find((item) => item === tab) ?? null
}

export interface CustomActionDeepLink {
  actionId: string | null
  tab: CustomActionEditorTab | null
  remainingSearch: string
}

export function consumeCustomActionDeepLink(search: string): CustomActionDeepLink | null {
  const params = new URLSearchParams(search)
  const keys = [
    CUSTOM_ACTION_ID_QUERY_PARAM,
    CUSTOM_ACTION_TAB_QUERY_PARAM,
    CUSTOM_ACTION_ADD_QUERY_PARAM,
  ]
  if (!keys.some((key) => params.has(key))) {
    return null
  }

  const actionId = params.get(CUSTOM_ACTION_ID_QUERY_PARAM)?.trim() || null
  const tab = parseCustomActionEditorTab(params.get(CUSTOM_ACTION_TAB_QUERY_PARAM))
  for (const key of keys) {
    params.delete(key)
  }
  const remaining = params.toString()
  return { actionId, tab, remainingSearch: remaining ? `?${remaining}` : "" }
}

/**
 * Opens `url` in a new tab from one of the extension's pages, then closes the
 * popup if that is where it was called. In Safari, `window.open` in the popup
 * opens a new window instead of a tab, and WebKit closes the popup only when
 * the popup closes itself; other browsers close it as the tab takes focus.
 */
export async function openInNewTab(url: string) {
  if (isInPageFrame()) {
    await sendMessage("openPage", { url })
    return
  }
  await browser.tabs.create({ url })
  // Not `tabs.getCurrent()`: in the popup, Safari answers with the tab the
  // popup belongs to, as it does in a tab.
  if (browser.extension.getViews({ type: "popup" }).includes(window)) window.close()
}

export async function openOptionsPage(options?: OpenOptionsPageOptions) {
  if (isInPageFrame()) {
    await sendMessage("openOptionsPage", options)
    return
  }
  const route = options?.route ?? ""

  try {
    await browser.tabs.create({
      active: true,
      url: browser.runtime.getURL(`/options.html${route ? `#${route}` : ""}`),
    })
    return
  } catch (error) {
    if (!browser.runtime.openOptionsPage) {
      throw error
    }
  }

  await browser.runtime.openOptionsPage()
}
