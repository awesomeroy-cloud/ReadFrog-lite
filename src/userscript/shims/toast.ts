interface ToastOptions {
  id?: string
  type?: "success" | "error" | "warning" | "info"
  title?: string
  description?: string
}

let toastContainer: HTMLDivElement | null = null

function ensureToastContainer(): HTMLDivElement {
  if (toastContainer?.isConnected) return toastContainer
  const host = document.createElement("div")
  host.id = "rf-us-toast-host"
  host.style.cssText =
    "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;flex-direction:column;gap:8px;pointer-events:none;"
  const shadow = host.attachShadow({ mode: "open" })
  const style = document.createElement("style")
  style.textContent = `
    .stack {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .toast {
      pointer-events: auto;
      max-width: min(380px, calc(100vw - 24px));
      padding: 9px 14px;
      border-radius: 10px;
      font-size: 13px;
      line-height: 1.4;
      background: #ffffff;
      color: #18181b;
      border: 1px solid #e4e4e7;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.14);
    }
    .toast[data-type="error"] { border-color: #fca5a5; color: #991b1b; background: #fef2f2; }
    .toast[data-type="warning"] { border-color: #fcd34d; color: #92400e; background: #fffbeb; }
    .toast[data-type="success"] { border-color: #86efac; color: #166534; background: #f0fdf4; }
    .desc { font-size: 12px; opacity: 0.85; margin-top: 2px; }
    @media (prefers-color-scheme: dark) {
      .toast { background: #18181b; color: #f4f4f5; border-color: #3f3f46; }
      .toast[data-type="error"] { background: #2c1215; border-color: #991b1b; color: #fca5a5; }
      .toast[data-type="warning"] { background: #2c1f0a; border-color: #92400e; color: #fcd34d; }
      .toast[data-type="success"] { background: #0f2417; border-color: #166534; color: #86efac; }
    }
  `
  const stack = document.createElement("div")
  stack.className = "stack"
  shadow.append(style, stack)
  ;(document.body || document.documentElement).append(host)
  toastContainer = stack
  return stack
}

function showToast(options: ToastOptions) {
  if (!options.title && !options.description) return
  const stack = ensureToastContainer()
  if (options.id) {
    stack.querySelector(`[data-toast-id="${options.id}"]`)?.remove()
  }
  const el = document.createElement("div")
  el.className = "toast"
  el.dataset.type = options.type ?? "info"
  if (options.id) el.dataset.toastId = options.id

  if (options.title) {
    const title = document.createElement("div")
    title.style.fontWeight = "500"
    title.textContent = options.title
    el.append(title)
  }
  if (options.description) {
    const desc = document.createElement("div")
    desc.className = "desc"
    desc.textContent = options.description
    el.append(desc)
  }

  stack.append(el)
  setTimeout(() => el.remove(), 3500)
}

export const toastManager = {
  add: showToast,
}

export const anchoredToastManager = {
  add: showToast,
}
