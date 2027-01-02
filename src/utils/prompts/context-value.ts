/**
 * Normalize optional prompt context strings (title, description, summary, content)
 * so whitespace-only values become `null`. Kept in a zero-dependency module so
 * background service-worker entrypoints never pull in content-side UI/toast code.
 */
export function normalizePromptContextValue(
  value: string | null | undefined,
): string | null | undefined {
  if (value === null || value === undefined) return value
  return value.trim() === "" ? null : value
}
