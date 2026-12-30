import type { TTSSynthesizeRequest, TTSSynthesizeResponse } from "@/types/tts-synthesize"
import { synthesizeCustomTTS } from "@/utils/server/custom-tts/synthesize"
import { synthesizeEdgeTTS } from "@/utils/server/edge-tts/api"

export async function synthesizeReadAloud(
  params: TTSSynthesizeRequest,
): Promise<TTSSynthesizeResponse> {
  if (params.custom) {
    return await synthesizeCustomTTS({ text: params.text, config: params.custom })
  }
  return await synthesizeEdgeTTS(params)
}
