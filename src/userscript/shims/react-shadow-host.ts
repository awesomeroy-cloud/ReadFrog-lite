export function removeReactShadowHost(shadowHost: Element): void {
  shadowHost.remove()
}

export function createReactShadowHost(): HTMLElement {
  return document.createElement("div")
}
