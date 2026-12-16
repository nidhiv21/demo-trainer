import { describe, expect, it } from 'vitest'
import { speakableText, voiceRelativePath, wavDurationSeconds } from './voice'

/** A minimal PCM .wav: 22050 Hz, 16-bit mono, with `seconds` of silence. */
function wav(seconds: number, extraChunk = false): Uint8Array {
  const rate = 22050
  const byteRate = rate * 2
  const dataSize = Math.round(seconds * byteRate)
  const extra = extraChunk ? 8 + 3 + 1 : 0 // odd-sized chunk plus its padding byte
  const buf = new Uint8Array(44 + extra + dataSize)
  const v = new DataView(buf.buffer)
  const put = (at: number, s: string): void => [...s].forEach((c, i) => (buf[at + i] = c.charCodeAt(0)))
  put(0, 'RIFF')
  v.setUint32(4, buf.length - 8, true)
  put(8, 'WAVE')
  put(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, byteRate, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  let at = 36
  if (extraChunk) {
    put(at, 'LIST')
    v.setUint32(at + 4, 3, true)
    at += 12
  }
  put(at, 'data')
  v.setUint32(at + 4, dataSize, true)
  return buf
}

describe('wavDurationSeconds', () => {
  it('reads the length from the header', () => {
    expect(wavDurationSeconds(wav(2.5))).toBeCloseTo(2.5)
  })
  it('skips other chunks, including odd-sized ones', () => {
    expect(wavDurationSeconds(wav(1, true))).toBeCloseTo(1)
  })
  it('returns null for something that is not a .wav', () => {
    expect(wavDurationSeconds(new TextEncoder().encode('hello world, not a wav'))).toBeNull()
  })
})

describe('voice file names', () => {
  it('uses the step id when it is safe', () => {
    expect(voiceRelativePath('step-a1b2', 'abc123')).toBe('audio/step-a1b2.wav')
  })
  it('replaces odd characters and adds a hash so names stay apart', () => {
    expect(voiceRelativePath('../evil id', 'abc123')).toBe('audio/___evil_id_abc123.wav')
  })
})

describe('speakableText', () => {
  it('trims and joins lines', () => {
    expect(speakableText('  First,\n click   File.  ')).toBe('First, click File.')
  })
})
