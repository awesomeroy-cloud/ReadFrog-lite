import { IconCheck, IconCopy } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/base-ui/button"
import { i18n } from "@/utils/i18n"

function useCopyFeedback() {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    [],
  )
  const copy = (text: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setCopied(false), 1500)
    })
  }
  return { copied, copy }
}

/** Copies an answer's text, and says so for a moment. */
export function CopyAnswerButton({ text }: { text: string }) {
  const { copied, copy } = useCopyFeedback()
  const label = copied ? i18n.t("action.copied") : i18n.t("action.copy")
  return (
    <Button
      variant="ghost-secondary"
      size="icon-sm"
      aria-label={label}
      title={label}
      onClick={() => copy(text)}
    >
      {copied ? <IconCheck className="text-success" /> : <IconCopy />}
    </Button>
  )
}
