export function parsePcmSampleRate(mimeType: string): number {
  const match = /rate=(\d+)/i.exec(mimeType)
  if (!match) return 24_000
  const parsed = Number.parseInt(match[1]!, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24_000
}

export function pcmToWav(
  pcm: Uint8Array,
  sampleRate = 24_000,
  channels = 1,
  bitsPerSample = 16,
): Uint8Array {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8
  const blockAlign = (channels * bitsPerSample) / 8
  const headerSize = 44
  const buffer = new ArrayBuffer(headerSize + pcm.byteLength)
  const view = new DataView(buffer)

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i))
    }
  }

  writeAscii(0, "RIFF")
  view.setUint32(4, 36 + pcm.byteLength, true)
  writeAscii(8, "WAVE")
  writeAscii(12, "fmt ")
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // Linear PCM format
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, bitsPerSample, true)
  writeAscii(36, "data")
  view.setUint32(40, pcm.byteLength, true)

  const out = new Uint8Array(buffer)
  out.set(pcm, headerSize)
  return out
}
