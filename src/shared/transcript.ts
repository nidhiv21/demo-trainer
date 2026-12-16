// Speech-to-text results: reading FFmpeg's whisper output, the transcript.json
// format, and turning it into subtitles. No Node or Electron imports here.
import { captionCues, type Cue } from './videoTimeline'

export const TRANSCRIPT_FILE = 'transcript.json'

export interface TranscriptSegment {
  /** Seconds from the start of the video (my_voice.wav is lined up with it). */
  start: number
  end: number
  text: string
}

export interface TranscriptFile {
  schema_version: 1
  /** Which speech model made it, e.g. "ggml-base.en.bin". */
  model: string
  audio: string
  segments: TranscriptSegment[]
}

/** Reads FFmpeg's whisper filter output (format=json): one JSON object per line, times in milliseconds. */
export function parseWhisperJsonLines(text: string): TranscriptSegment[] {
  const segments: TranscriptSegment[] = []
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) continue
    try {
      const o = JSON.parse(trimmed) as { start?: unknown; end?: unknown; text?: unknown }
      if (typeof o.start !== 'number' || typeof o.end !== 'number' || typeof o.text !== 'string') continue
      const words = o.text.replace(/\s+/g, ' ').trim()
      // Whisper marks non-speech as e.g. "[BLANK_AUDIO]" or "(music)": not subtitles.
      if (!words || /^[[(].*[\])]$/.test(words)) continue
      segments.push({ start: o.start / 1000, end: Math.max(o.start, o.end) / 1000, text: words })
    } catch {
      // Skip a broken line; the rest can still be used.
    }
  }
  return segments
}

/** Checks a parsed transcript.json. Returns null when it can't be used. */
export function checkTranscript(data: unknown): TranscriptFile | null {
  if (typeof data !== 'object' || data === null) return null
  const d = data as Record<string, unknown>
  if (!Array.isArray(d.segments)) return null
  const segments: TranscriptSegment[] = []
  for (const s of d.segments as unknown[]) {
    if (typeof s !== 'object' || s === null) return null
    const seg = s as Record<string, unknown>
    if (typeof seg.start !== 'number' || typeof seg.end !== 'number' || typeof seg.text !== 'string') return null
    if (!Number.isFinite(seg.start) || !Number.isFinite(seg.end) || seg.end < seg.start) return null
    segments.push({ start: seg.start, end: seg.end, text: seg.text })
  }
  return {
    schema_version: 1,
    model: typeof d.model === 'string' ? d.model : '',
    audio: typeof d.audio === 'string' ? d.audio : '',
    segments
  }
}

/** Subtitles from what you actually said: each segment split into short chunks over its own time. */
export function transcriptCues(segments: TranscriptSegment[], videoDuration: number): Cue[] {
  const cues: Cue[] = []
  for (const s of [...segments].sort((a, b) => a.start - b.start)) {
    const start = Math.max(0, Math.min(s.start, videoDuration))
    const end = Math.max(start, Math.min(s.end, videoDuration))
    if (end - start < 0.05) continue
    cues.push(...captionCues(s.text, start, end - start))
  }
  return cues
}

/** Safely puts a value in single quotes inside an FFmpeg filter, e.g. a model file name. */
export function quoteFilterValue(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "'\\''")}'`
}

/** The audio filter that turns speech into text with the given model file (found in FFmpeg's working folder). */
export function whisperFilter(modelFileName: string): string {
  return `whisper=model=${quoteFilterValue(modelFileName)}:language=en:use_gpu=false:queue=20:destination='pipe\\:1':format=json`
}
