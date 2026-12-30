import type { LanguageTag } from "@read-frog/definitions"
import type { PageSource } from "@/utils/page-source"
import type { ReadAloudSource } from "@/utils/read-aloud/language"
import { atom } from "jotai"

export interface CustomActionRequest {
  actionId: string
  selectionText: string
  cleanSelection: string
  contextText: string
  page: PageSource
  targetCode?: LanguageTag
  readAloud: ReadAloudSource
  sessionKey: number
  rerunNonce: number
}

export const customActionRequestAtom = atom<CustomActionRequest | null>(null)
