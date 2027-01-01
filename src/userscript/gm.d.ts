interface GMXmlHttpRequestResponse<T = unknown> {
  status: number
  statusText: string
  responseHeaders: string
  response: T
  responseText: string
}

interface GMXmlHttpRequestDetails<T = unknown> {
  method?: string
  url: string
  headers?: Record<string, string>
  data?: string | ArrayBuffer | Blob | FormData
  responseType?: "arraybuffer" | "blob" | "json" | "text"
  timeout?: number
  onload?: (response: GMXmlHttpRequestResponse<T>) => void
  onprogress?: (response: GMXmlHttpRequestResponse<T>) => void
  onerror?: (error: unknown) => void
  ontimeout?: () => void
  onabort?: () => void
}

declare function GM_getValue<T>(key: string, defaultValue?: T): T
declare function GM_setValue(key: string, value: unknown): void
declare function GM_xmlhttpRequest<T = unknown>(
  details: GMXmlHttpRequestDetails<T>,
): {
  abort?: () => void
}
declare function GM_registerMenuCommand(name: string, fn: () => void): number
declare function GM_addValueChangeListener<T = unknown>(
  name: string,
  callback: (name: string, oldValue: T, newValue: T, remote: boolean) => void,
): number
declare const unsafeWindow: Window & typeof globalThis
