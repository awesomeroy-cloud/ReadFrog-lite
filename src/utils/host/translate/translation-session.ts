import type { SerializableProviderRef } from "@/utils/providers/provider-ref"

let currentPageTranslationSessionId: string | null = null
let sessionCounter = 0
let currentSessionProviderRef: SerializableProviderRef | null = null

export function beginPageTranslationSession(): string {
  sessionCounter += 1
  currentSessionProviderRef = null
  currentPageTranslationSessionId = `${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}-${sessionCounter}`
  return currentPageTranslationSessionId
}

export function endPageTranslationSession(): string | null {
  const endedSessionId = currentPageTranslationSessionId
  currentPageTranslationSessionId = null
  currentSessionProviderRef = null
  return endedSessionId
}

export function getPageTranslationSessionId(): string | null {
  return currentPageTranslationSessionId
}

export function setPageTranslationSessionProviderRef(providerRef: SerializableProviderRef): void {
  currentSessionProviderRef = providerRef
}

export function getPageTranslationSessionProviderRef(): {
  providerRef: SerializableProviderRef
} | null {
  return currentSessionProviderRef ? { providerRef: currentSessionProviderRef } : null
}

const requestFailureListeners = new Set<(error: unknown) => void>()

export function onPageTranslationRequestFailed(listener: (error: unknown) => void): () => void {
  requestFailureListeners.add(listener)
  return () => {
    requestFailureListeners.delete(listener)
  }
}

export function reportPageTranslationRequestFailed(error: unknown): void {
  requestFailureListeners.forEach((listener) => listener(error))
}

const claimedRequestFailures = new WeakSet<object>()

export function claimPageTranslationRequestFailure(error: unknown): void {
  if (typeof error === "object" && error !== null) {
    claimedRequestFailures.add(error)
  }
}

export function isPageTranslationRequestFailureClaimed(error: unknown): boolean {
  return typeof error === "object" && error !== null && claimedRequestFailures.has(error)
}
