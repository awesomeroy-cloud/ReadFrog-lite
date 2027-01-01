function parseHeaders(rawHeaders: string): Headers {
  const headers = new Headers()
  for (const line of rawHeaders.split(/\r?\n/)) {
    const colonIndex = line.indexOf(":")
    if (colonIndex <= 0) continue
    const key = line.slice(0, colonIndex).trim()
    const value = line.slice(colonIndex + 1).trim()
    if (key) headers.append(key, value)
  }
  return headers
}

function toRecordHeaders(initHeaders?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {}
  if (!initHeaders) return out
  const headers = new Headers(initHeaders)
  headers.forEach((value, key) => {
    out[key] = value
  })
  return out
}

export async function gmFetch(input: string, init: RequestInit = {}): Promise<Response> {
  if (typeof GM_xmlhttpRequest !== "function") {
    return globalThis.fetch(input, init)
  }

  return await new Promise<Response>((resolve, reject) => {
    const body =
      typeof init.body === "string" ||
      init.body instanceof ArrayBuffer ||
      init.body instanceof Blob ||
      init.body instanceof FormData
        ? init.body
        : undefined

    const req = GM_xmlhttpRequest<ArrayBuffer>({
      method: init.method ?? "GET",
      url: input,
      headers: toRecordHeaders(init.headers),
      ...(body !== undefined ? { data: body } : {}),
      responseType: "arraybuffer",
      onload: (res) => {
        const headers = parseHeaders(res.responseHeaders ?? "")
        const buffer =
          res.response instanceof ArrayBuffer
            ? res.response
            : new TextEncoder().encode(res.responseText ?? "").buffer
        const status = res.status || 200
        const nullBodyStatus = status === 204 || status === 205 || status === 304
        resolve(
          new Response(nullBodyStatus ? null : buffer, {
            status,
            statusText: res.statusText || "",
            headers,
          }),
        )
      },
      onerror: (err) => {
        reject(
          err instanceof Error ? err : new Error("Network request failed via GM_xmlhttpRequest"),
        )
      },
      ontimeout: () => {
        reject(new Error("Request timed out via GM_xmlhttpRequest"))
      },
      onabort: () => {
        reject(new DOMException("Aborted", "AbortError"))
      },
    })

    if (init.signal) {
      if (init.signal.aborted) {
        req.abort?.()
        return
      }
      init.signal.addEventListener("abort", () => req.abort?.(), { once: true })
    }
  })
}
