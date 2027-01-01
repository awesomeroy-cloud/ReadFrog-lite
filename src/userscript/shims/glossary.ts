export function resolveGlossaryTerms(): Promise<{ terms: never[]; revision: string }> {
  return Promise.resolve({ terms: [], revision: "" })
}
