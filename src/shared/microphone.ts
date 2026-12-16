// Pure helpers for recording your own voice: reading FFmpeg's microphone list and
// level readings, the meter's scale, and lining the voice up with the video.
// No Node or Electron imports here, so it is easy to unit test.

export const MY_VOICE_FILE = 'my_voice.wav'
/** The voice as FFmpeg records it, before it is lined up with the video. Deleted afterwards. */
export const MY_VOICE_RAW_FILE = 'my_voice.raw.wav'
/** How much sound FFmpeg collects from the microphone at a time, in milliseconds. Small = less delay. */
export const MIC_BUFFER_MS = 50

export interface Microphone {
  /** The name Windows shows, e.g. "Microphone Array (Realtek Audio)". */
  name: string
}

/** Reads the microphones from "ffmpeg -list_devices true -f dshow -i dummy". */
export function parseDshowMicrophones(stderr: string): Microphone[] {
  const mics: Microphone[] = []
  const seen = new Set<string>()
  for (const line of stderr.split(/\r?\n/)) {
    const m = /"(.+)" \(audio\)\s*$/.exec(line)
    if (m && !seen.has(m[1])) {
      seen.add(m[1])
      mics.push({ name: m[1] })
    }
  }
  return mics
}

/** The FFmpeg input that records from a microphone, with real clock times so it can be lined up with the screen. */
export function micInputArgs(name: string): string[] {
  return ['-f', 'dshow', '-audio_buffer_size', String(MIC_BUFFER_MS), '-use_wallclock_as_timestamps', '1', '-i', `audio=${name}`]
}

/** Reads the start time (seconds since 1970) of the microphone input from FFmpeg's output. */
export function parseDshowStartTime(stderr: string): number | null {
  const m = /Input #\d+, dshow[\s\S]*?start: (\d+(?:\.\d+)?)/.exec(stderr)
  return m ? Number(m[1]) : null
}

/**
 * How many seconds of silence to put at the start of the voice so it lines up with the video.
 * Negative means the voice started first and that much must be cut from its start.
 * Each piece of sound is time-stamped when it arrives, which is about one buffer after it
 * was spoken, so the buffer length is taken off.
 */
export function voiceLeadIn(videoStartEpoch: number, micStartEpoch: number, bufferMs = MIC_BUFFER_MS): number {
  return Math.round((micStartEpoch - bufferMs / 1000 - videoStartEpoch) * 1000) / 1000
}

/** FFmpeg arguments that turn the raw voice into my_voice.wav, lined up with the video and exactly as long. */
export function alignVoiceArgs(rawPath: string, outPath: string, leadIn: number, videoDuration: number): string[] {
  const input = leadIn < 0 ? ['-ss', (-leadIn).toFixed(3), '-i', rawPath] : ['-i', rawPath]
  const filters = [leadIn > 0 ? `adelay=delays=${Math.round(leadIn * 1000)}:all=1` : '', 'apad'].filter(Boolean).join(',')
  return ['-hide_banner', '-y', ...input, '-af', filters, '-t', videoDuration.toFixed(3), '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', outPath]
}

/** Arguments for the level meter: reads the microphone and prints a loudness reading about 10 times a second. */
export function levelMeterArgs(name: string): string[] {
  return [
    '-hide_banner',
    '-nostats',
    '-f',
    'dshow',
    '-audio_buffer_size',
    String(MIC_BUFFER_MS),
    '-i',
    `audio=${name}`,
    '-af',
    'asetnsamples=n=4800:p=0,astats=metadata=1:reset=1:measure_overall=Peak_level:measure_perchannel=none,ametadata=mode=print:key=lavfi.astats.Overall.Peak_level',
    '-f',
    'null',
    '-'
  ]
}

/** Reads loudness readings (dB, 0 = loudest; -Infinity = total silence) from the meter's output. */
export function parsePeakLevels(text: string): number[] {
  const levels: number[] = []
  for (const m of text.matchAll(/lavfi\.astats\.Overall\.Peak_level=(-?inf|-?\d+(?:\.\d+)?)/g)) {
    levels.push(m[1].endsWith('inf') ? -Infinity : Number(m[1]))
  }
  return levels
}

/** Loudness (dB) to how full the meter is (0 to 1). -60 dB and quieter is empty. */
export function levelToMeter(db: number): number {
  if (!Number.isFinite(db)) return 0
  return Math.min(1, Math.max(0, (db + 60) / 60))
}

/**
 * True when the readings are total digital silence (not even a little room noise).
 * A working microphone always picks up some noise; complete silence usually means
 * Windows is blocking the microphone.
 */
export function isDigitalSilence(levels: number[]): boolean {
  return levels.length > 0 && levels.every((l) => !Number.isFinite(l) || l <= -140)
}

/** Plain-language message for a microphone that FFmpeg could not open. */
export function micOpenProblem(stderr: string, name: string): string {
  if (/Could not find audio only device|Could not find audio device|No such file|not found/i.test(stderr)) {
    return `The microphone "${name}" was not found. Check that it is plugged in, then choose it again in the microphone list.`
  }
  if (/denied|Access is denied|0x80070005/i.test(stderr)) {
    return 'Windows is blocking the microphone. Open Settings → Privacy & security → Microphone and turn on "Let desktop apps access your microphone", then try again.'
  }
  return `The microphone "${name}" could not be used. Close other programs that may be using it (for example Teams or Zoom), check that it is plugged in, then try again. If Windows is blocking it, open Settings → Privacy & security → Microphone and turn on "Let desktop apps access your microphone".`
}

export const MIC_SILENT_MESSAGE =
  'Demo Trainer hears complete silence from this microphone. Windows may be blocking it: open Settings → Privacy & security → Microphone and turn on "Let desktop apps access your microphone". Or choose another microphone.'
