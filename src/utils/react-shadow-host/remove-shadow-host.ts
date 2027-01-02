/**
 * Unmount and remove a React shadow host without statically importing React
 * into modules that only clean up hosts (e.g. PageTranslationManager).
 */
export function removeReactShadowHost(shadowHost: HTMLElement): void {
  if (!(shadowHost as any).__reactShadowContainerCleaned) {
    ;(shadowHost as any).__reactShadowContainerCleanup?.()
    ;(shadowHost as any).__reactShadowContainerCleaned = true
  }
  shadowHost.remove()
}
