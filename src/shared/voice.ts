// Pure helpers for the Windows voice: file names, the text that is spoken,
// and reading a .wav file's length. No Node or Electron imports here.

export const AUDIO_DIR = 'audio'
export const VOICE_MANIFEST = 'audio/voices.json'

/** Bump this when the way voices are made changes, so old .wav files are made again. */
export const VOICE_ENGINE = 'windows-sapi-1'

/** The text the voice speaks: trimmed, with runs of spaces and line breaks made single spaces. */
export function speakableText(narration: string): string {
  return narration.replace(/\s+/g, ' ').trim()
}

/**
 * A safe file name for a step's voice, e.g. "audio/step-a1b2.wav".
 * Ids written by hand or by /process-demo could contain odd characters, so
 * anything other than letters, digits, - and _ is replaced. `shortHash` keeps
 * two different odd ids from ending up with the same file name.
 */
export function voiceRelativePath(stepId: string, shortHash: string): string {
  const safe = stepId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60)
  const name = safe === stepId && safe !== '' ? safe : `${safe || 'step'}_${shortHash}`
  return `${AUDIO_DIR}/${name}.wav`
}

/**
 * Length of a PCM .wav file in seconds, read from its header.
 * Returns null when the bytes aren't a .wav file we understand.
 */
export function wavDurationSeconds(bytes: Uint8Array): number | null {
  if (bytes.length < 12) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at: number): string => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3])
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null

  let byteRate = 0
  let at = 12
  while (at + 8 <= bytes.length) {
    const id = tag(at)
    const size = view.getUint32(at + 4, true)
    if (id === 'fmt ' && at + 16 <= bytes.length) {
      byteRate = view.getUint32(at + 16, true)
    } else if (id === 'data') {
      if (byteRate <= 0) return null
      // Some writers leave the size as 0 or too big; use what is really there.
      const available = bytes.length - (at + 8)
      const dataSize = size === 0 || size > available ? available : size
      return dataSize / byteRate
    }
    at += 8 + size + (size % 2) // chunks are padded to an even length
  }
  return null
}
