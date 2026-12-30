import type { CustomTTSProvider } from "@/types/config/tts"
import type { EdgeTTSErrorPayload, EdgeTTSSynthesizeWireSuccess } from "@/types/edge-tts"
import type { EdgeTTSRequestParams } from "@/utils/server/edge-tts/types"

export interface CustomTTSRequestConfig {
  provider: CustomTTSProvider
  baseURL?: string
  apiKey?: string
  model?: string
  voice?: string
  language?: string | null
  speed?: number
}

export interface CustomTTSVoiceOption {
  id: string
  name: string
  language?: string
}

export interface CustomTTSListVoicesRequest {
  provider: CustomTTSProvider
  baseURL?: string
  apiKey?: string
  model?: string
}

export type CustomTTSListVoicesResponse =
  | { ok: true; voices: CustomTTSVoiceOption[] }
  | { ok: false; error: { status?: number; message: string } }

export interface TTSSynthesizeRequest extends EdgeTTSRequestParams {
  custom?: CustomTTSRequestConfig
}

export interface TTSSynthesizeFailure {
  ok: false
  error: EdgeTTSErrorPayload
}

export interface TTSSynthesizeSuccess {
  ok: true
  audio: ArrayBuffer
  contentType: string
}

export type TTSSynthesizeResponse = TTSSynthesizeSuccess | TTSSynthesizeFailure

export type TTSSynthesizeWireResponse = EdgeTTSSynthesizeWireSuccess | TTSSynthesizeFailure
