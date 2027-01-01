import type { UserscriptConfig } from "./platform/storage"
import type { UserscriptTranslator } from "./translator"

export interface SubtitleCue {
  start: number
  end: number
  text: string
}

const LOOKAHEAD_CUES = 15

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
}

export function parseYouTubeTimedText(raw: string): SubtitleCue[] {
  const trimmed = raw.trim()
  if (!trimmed) return []

  if (trimmed.startsWith("{")) {
    try {
      const data = JSON.parse(trimmed) as {
        events?: Array<{
          tStartMs?: number
          dDurationMs?: number
          segs?: Array<{ utf8?: string }>
        }>
      }
      const cues: SubtitleCue[] = []
      for (const ev of data.events ?? []) {
        if (!ev.segs || typeof ev.tStartMs !== "number") continue
        const text = ev.segs
          .map((seg) => seg.utf8 ?? "")
          .join("")
          .replace(/\s+/g, " ")
          .trim()
        if (!text) continue
        const start = ev.tStartMs / 1000
        const duration = Math.max(0.5, (ev.dDurationMs ?? 2000) / 1000)
        cues.push({ start, end: start + duration, text })
      }
      return cues
    } catch {
      return []
    }
  }

  const cues: SubtitleCue[] = []
  const re = /<text\s+start="([\d.]+)"(?:\s+dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g
  let match: RegExpExecArray | null
  while ((match = re.exec(trimmed)) !== null) {
    const start = Number(match[1])
    const dur = Number(match[2] ?? "2")
    const text = decodeXmlEntities(match[3]!.replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim()
    if (!Number.isFinite(start) || !text) continue
    cues.push({ start, end: start + (Number.isFinite(dur) ? dur : 2), text })
  }
  return cues
}

export function parseBilibiliSubtitle(raw: string): SubtitleCue[] {
  try {
    const data = JSON.parse(raw) as {
      body?: Array<{ from?: number; to?: number; content?: string }>
    }
    const cues: SubtitleCue[] = []
    for (const item of data.body ?? []) {
      const text = item.content?.replace(/\s+/g, " ").trim() ?? ""
      if (typeof item.from !== "number" || typeof item.to !== "number" || !text) continue
      cues.push({ start: item.from, end: item.to, text })
    }
    return cues
  } catch {
    return []
  }
}

export function findActiveCue(cues: SubtitleCue[], timeSeconds: number): number {
  let lo = 0
  let hi = cues.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const cue = cues[mid]!
    if (timeSeconds < cue.start) {
      hi = mid - 1
    } else if (timeSeconds > cue.end) {
      lo = mid + 1
    } else {
      return mid
    }
  }
  return -1
}

function toSrtTimestamp(seconds: number): string {
  const clamped = Math.max(0, seconds)
  const totalMs = Math.round(clamped * 1000)
  const hours = Math.floor(totalMs / 3_600_000)
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000)
  const secs = Math.floor((totalMs % 60_000) / 1000)
  const ms = totalMs % 1000
  const pad = (n: number, len = 2) => String(n).padStart(len, "0")
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)},${pad(ms, 3)}`
}

export function formatSrt(cues: SubtitleCue[], translations: Map<number, string>): string {
  return cues
    .map((cue, index) => {
      const translated = translations.get(index)?.trim()
      const lines = translated ? `${cue.text}\n${translated}` : cue.text
      return `${index + 1}\n${toSrtTimestamp(cue.start)} --> ${toSrtTimestamp(cue.end)}\n${lines}`
    })
    .join("\n\n")
}

function getSubtitlePlatform(hostname: string): "youtube" | "bilibili" | null {
  const host = hostname.toLowerCase()
  if (host.includes("youtube.com")) return "youtube"
  if (host.includes("bilibili.com")) return "bilibili"
  return null
}

function isSubtitleUrl(url: string, platform: "youtube" | "bilibili"): boolean {
  if (platform === "youtube") return url.includes("/api/timedtext")
  return url.includes("aisubtitle.hdslb.com") || url.includes("bfs/subtitle")
}

export class UserscriptSubtitleController {
  private cues: SubtitleCue[] = []
  private translations = new Map<number, string>()
  private inflightIndices = new Set<number>()
  private installed = false
  private mounted = false
  private videoEl: HTMLVideoElement | null = null
  private overlayHost: HTMLDivElement | null = null
  private overlayText: HTMLDivElement | null = null
  private activeCueIndex = -1
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private listeners = new Set<() => void>()

  constructor(
    private readonly translator: UserscriptTranslator,
    private readonly getConfig: () => UserscriptConfig,
    private readonly onToggleEnabled?: (enabled: boolean) => void,
  ) {}

  isSupportedSite(): boolean {
    return getSubtitlePlatform(location.hostname) !== null
  }

  hasCues(): boolean {
    return this.cues.length > 0
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emitChange() {
    for (const listener of this.listeners) listener()
  }

  installInterceptor() {
    if (this.installed) return
    const platform = getSubtitlePlatform(location.hostname)
    if (!platform) return
    this.installed = true

    const win =
      typeof unsafeWindow !== "undefined" && unsafeWindow ? unsafeWindow : globalThis.window
    const originalFetch = win.fetch?.bind(win)
    if (originalFetch) {
      win.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await originalFetch(input, init)
        try {
          const url =
            typeof input === "string" ? input : input instanceof URL ? input.href : input.url
          if (isSubtitleUrl(url, platform)) {
            response
              .clone()
              .text()
              .then((text) => this.ingestPayload(text, platform))
              .catch(() => {})
          }
        } catch {
          // Never break host page fetch.
        }
        return response
      }
    }

    const xhrProto = win.XMLHttpRequest?.prototype
    if (xhrProto) {
      // oxlint-disable-next-line typescript/unbound-method
      const originalOpen = xhrProto.open
      // oxlint-disable-next-line typescript/unbound-method
      const originalSend = xhrProto.send
      const urlMap = new WeakMap<XMLHttpRequest, string>()

      xhrProto.open = function (
        method: string,
        url: string | URL,
        async?: boolean,
        username?: string | null,
        password?: string | null,
      ) {
        urlMap.set(this, typeof url === "string" ? url : url.href)
        return originalOpen.call(this, method, url, async ?? true, username, password)
      }

      const ingest = (text: string) => this.ingestPayload(text, platform)
      xhrProto.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
        const url = urlMap.get(this) ?? ""
        if (isSubtitleUrl(url, platform)) {
          this.addEventListener("load", () => {
            try {
              if (typeof this.responseText === "string") ingest(this.responseText)
            } catch {
              // Ignore non-text responses.
            }
          })
        }
        return originalSend.call(this, body)
      }
    }
  }

  private ingestPayload(raw: string, platform: "youtube" | "bilibili") {
    const cues = platform === "youtube" ? parseYouTubeTimedText(raw) : parseBilibiliSubtitle(raw)
    if (cues.length === 0) return
    this.cues = cues
    this.translations.clear()
    this.inflightIndices.clear()
    this.activeCueIndex = -1
    this.emitChange()
    if (this.videoEl) {
      void this.updateCueDisplay()
    }
  }

  mount() {
    if (this.mounted || !this.isSupportedSite()) return
    this.mounted = true
    this.attachToVideo()
    this.pollTimer = setInterval(() => {
      if (!this.videoEl || !this.videoEl.isConnected) {
        this.attachToVideo()
      }
    }, 1500)
  }

  private attachToVideo() {
    const video = document.querySelector("video")
    if (!video || video === this.videoEl) return
    if (this.videoEl) {
      this.videoEl.removeEventListener("timeupdate", this.handleTimeUpdate)
    }
    this.videoEl = video
    this.videoEl.addEventListener("timeupdate", this.handleTimeUpdate)

    const container =
      video.closest(".html5-video-player, .bpx-player-video-area") ?? video.parentElement
    if (!container) return

    this.overlayHost?.remove()
    const host = document.createElement("div")
    host.id = "rf-us-subtitle-host"
    host.style.cssText =
      "position:absolute;left:50%;bottom:12%;transform:translateX(-50%);z-index:2147483600;pointer-events:none;max-width:85%;text-align:center;"
    const shadow = host.attachShadow({ mode: "open" })
    const style = document.createElement("style")
    style.textContent = `
      .cue {
        display: inline-block;
        padding: 4px 12px;
        border-radius: 6px;
        background: rgba(0, 0, 0, 0.72);
        color: #fff;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        line-height: 1.4;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
      }
      .orig { opacity: 0.88; font-size: 0.88em; }
      .trans { color: #86efac; margin-top: 2px; }
    `
    const box = document.createElement("div")
    box.className = "cue"
    box.style.display = "none"
    shadow.append(style, box)
    container.append(host)
    this.overlayHost = host
    this.overlayText = box
  }

  private handleTimeUpdate = () => {
    void this.updateCueDisplay()
  }

  private async updateCueDisplay() {
    const config = this.getConfig()
    if (!this.overlayText || !this.videoEl || !config.subtitles.enabled || this.cues.length === 0) {
      if (this.overlayText) this.overlayText.style.display = "none"
      return
    }

    const idx = findActiveCue(this.cues, this.videoEl.currentTime)
    if (idx < 0) {
      this.overlayText.style.display = "none"
      return
    }

    this.activeCueIndex = idx
    void this.preloadWindow(idx, config)

    const cue = this.cues[idx]!
    const translated = this.translations.get(idx) ?? ""
    this.overlayText.style.fontSize = `${config.subtitles.fontSize}px`
    this.overlayText.style.display = "inline-block"
    this.overlayText.textContent = ""

    if (config.subtitles.displayMode === "bilingual" || !translated) {
      const origDiv = document.createElement("div")
      origDiv.className = "orig"
      origDiv.textContent = cue.text
      this.overlayText.append(origDiv)
    }
    if (translated) {
      const transDiv = document.createElement("div")
      transDiv.className = "trans"
      transDiv.textContent = translated
      this.overlayText.append(transDiv)
    }
  }

  private async preloadWindow(startIndex: number, config: UserscriptConfig) {
    const end = Math.min(this.cues.length, startIndex + LOOKAHEAD_CUES)
    const missing: Array<{ index: number; text: string }> = []
    for (let i = startIndex; i < end; i++) {
      if (this.translations.has(i) || this.inflightIndices.has(i)) continue
      this.inflightIndices.add(i)
      missing.push({ index: i, text: this.cues[i]!.text })
    }
    if (missing.length === 0) return

    try {
      const translated = await this.translator.translateBatch(
        missing.map((m) => m.text),
        config,
      )
      for (let i = 0; i < missing.length; i++) {
        const entry = missing[i]!
        this.translations.set(entry.index, translated[i] ?? "")
      }
      if (this.activeCueIndex >= startIndex && this.activeCueIndex < end) {
        void this.updateCueDisplay()
      }
    } catch {
      // Leave un-cached so next cue tick can retry.
    } finally {
      for (const entry of missing) this.inflightIndices.delete(entry.index)
    }
  }

  toggle(): boolean {
    const next = !this.getConfig().subtitles.enabled
    this.onToggleEnabled?.(next)
    if (!next && this.overlayText) {
      this.overlayText.style.display = "none"
    } else {
      void this.updateCueDisplay()
    }
    return next
  }

  exportSrt() {
    if (this.cues.length === 0) return
    const content = formatSrt(this.cues, this.translations)
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `${document.title.replace(/[^\w\u4e00-\u9fa5-]+/g, "_") || "subtitles"}.srt`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  unmount() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    if (this.videoEl) {
      this.videoEl.removeEventListener("timeupdate", this.handleTimeUpdate)
      this.videoEl = null
    }
    this.overlayHost?.remove()
    this.overlayHost = null
    this.overlayText = null
    this.mounted = false
  }
}
