import type { UserscriptConfig } from "../platform/storage"
import type { UserscriptTranslator } from "../translator"

interface MessageBridge {
  translator: UserscriptTranslator
  getConfig: () => UserscriptConfig
  onStateChange?: (enabled: boolean) => void
}

let bridge: MessageBridge | null = null

export function bindUserscriptMessageBridge(next: MessageBridge): void {
  bridge = next
}

export function sendMessage(type: string, data?: unknown): Promise<unknown> {
  if (!bridge) return Promise.resolve(undefined)

  if (type === "enqueueTranslateRequest") {
    const payload = (data ?? {}) as {
      text?: string
      hash?: string
      textFormat?: "plain" | "html"
      sessionId?: string
    }
    return bridge.translator.translate(payload.text ?? "", bridge.getConfig(), {
      hash: payload.hash,
      textFormat: payload.textFormat,
      sessionId: payload.sessionId,
    })
  }

  if (type === "cancelPageTranslationRequests") {
    const payload = (data ?? {}) as { sessionId?: string }
    if (payload.sessionId) {
      bridge.translator.cancelSession(payload.sessionId)
    }
    return Promise.resolve(undefined)
  }

  if (type === "setAndNotifyPageTranslationStateChangedByManager") {
    const payload = (data ?? {}) as { enabled?: boolean }
    if (typeof payload.enabled === "boolean") {
      bridge.onStateChange?.(payload.enabled)
    }
    return Promise.resolve(undefined)
  }

  if (type === "getOrGenerateWebPageSummary") {
    return Promise.resolve("")
  }

  return Promise.resolve(undefined)
}

export function onMessage(_type: string, _callback: (msg: unknown) => void): () => void {
  return () => {}
}
