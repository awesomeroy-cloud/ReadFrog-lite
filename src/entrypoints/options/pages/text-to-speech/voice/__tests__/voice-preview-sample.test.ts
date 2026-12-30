import { describe, expect, it } from "vitest"
import { getVoicePreviewSample } from "../voice-preview-sample"

describe("getVoicePreviewSample", () => {
  it.each([
    ["ja-JP-NanamiNeural", "zh-CN"],
    ["es-MX-DaliaNeural", "zh-CN"],
    ["en-US-Harper:MAI-Voice-2", "en"],
    ["zh-CN-henan-YundengNeural", "zh-CN"],
    ["wuu-CN-XiaotongNeural", "zh-CN"],
    ["yue-CN-XiaoMinNeural", "zh-CN"],
    ["zh-HK-HiuGaaiNeural", "zh-CN"],
    ["zh-TW-YunJheNeural", "zh-CN"],
    ["fr-FR-HenriNeural", "zh-CN"],
  ])("previews %s with the %s sentence", (voice, locale) => {
    expect(getVoicePreviewSample(voice)).toBe(`options.tts.voice.language.previewSample@${locale}`)
  })
})
