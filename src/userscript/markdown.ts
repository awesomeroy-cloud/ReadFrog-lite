function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function formatInline(escaped: string): string {
  return escaped
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
}

export function renderSafeMarkdown(raw: string): string {
  const escaped = escapeHtml(raw)
  const segments = escaped.split(/```(?:[a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g)
  const out: string[] = []

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i] ?? ""
    if (i % 2 === 1) {
      out.push(`<pre><code>${seg.replace(/\n$/, "")}</code></pre>`)
      continue
    }

    const lines = seg.split(/\r?\n/)
    let inList = false
    for (const line of lines) {
      const heading = line.match(/^(#{1,4})\s+(.*)$/)
      if (heading) {
        if (inList) {
          out.push("</ul>")
          inList = false
        }
        const level = heading[1]!.length
        out.push(`<h${level}>${formatInline(heading[2]!)}</h${level}>`)
        continue
      }

      const listItem = line.match(/^\s*[-*•]\s+(.*)$/)
      if (listItem) {
        if (!inList) {
          out.push("<ul>")
          inList = true
        }
        out.push(`<li>${formatInline(listItem[1]!)}</li>`)
        continue
      }

      if (inList) {
        out.push("</ul>")
        inList = false
      }

      if (!line.trim()) {
        out.push("<br/>")
      } else {
        out.push(`<p>${formatInline(line)}</p>`)
      }
    }
    if (inList) out.push("</ul>")
  }

  return out.join("")
}
