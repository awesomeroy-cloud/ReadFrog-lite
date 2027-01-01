import type { SiteRule } from "@/types/config/site-rules"
import { BUILT_IN_SITE_RULES } from "@/utils/site-rules/built-in"

export function getActiveBuiltInSiteRules(): SiteRule[] {
  return BUILT_IN_SITE_RULES
}

export function setRemoteSiteRulesDocument(): void {}

export function subscribeActiveBuiltInSiteRules(): () => void {
  return () => {}
}

export function loadRemoteSiteRules(): Promise<void> {
  return Promise.resolve()
}

export function ensureRemoteSiteRulesLoaded(): Promise<void> {
  return Promise.resolve()
}
