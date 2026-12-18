// Pure maths for the training video: where each step lands in the new video,
// how long to freeze on the frame before each click while the voice plays, the subtitles, and the FFmpeg filter text.
// No Node or Electron imports here, so it is easy to unit test.
import { highlightThickness, type Size } from './exportLayout'
import { boxShown, type HighlightBox, type Step } from './project'
import { SCREENSHOT_OFFSET_SECONDS } from './recording'

export const VIDEO_FPS = 30
/** A short pause after each voice before the video moves on, in seconds. */
export const VOICE_BREATH = 0.4
/**
 * How far before the click the frozen frame is taken, in seconds. The same as the
 * screenshots, so the video's frozen frame matches the step's screenshot.
 */
export const PRE_CLICK = SCREENSHOT_OFFSET_SECONDS
/** How long the red box stays on after the click plays, in seconds, so viewers see the click land in it. */
export const BOX_AFTER_CLICK = 0.5
/**
 * With your own voice there is no freeze, so the box shows up this long before the click
 * (but never before the previous step's box has gone), so viewers can see where you will click.
 */
export const BOX_BEFORE_CLICK_MY_VOICE = 1.5
/** The id used for the single "voice" of a project that uses your own recorded voice. */
export const MY_VOICE_ID = 'my-voice'
/** The shortest piece of the recording we cut, so a frozen frame always has a frame to copy. */
export const MIN_PIECE = 0.1
/** Highlight colour in the video, the same red as in the Word and PowerPoint exports. */
export const VIDEO_HIGHLIGHT_COLOR = '0xEF4444'
export const SRT_FILE = 'training.srt'

export type TimelineStep = Pick<Step, 'id' | 'start_time' | 'end_time' | 'highlight_box' | 'narration_text' | 'show_box'>

/** One cut of the recording, in the order it appears in the new video. */
export interface Piece {
  /** Seconds in recording.mp4. */
  srcStart: number
  srcEnd: number
  /** Seconds to hold the first frame (the moment before the click) while the voice plays. */
  freeze: number
  stepId: string | null
  /** Where the piece starts in the new video. */
  outStart: number
}

/** When a step's red box is on screen, in seconds of the new video. */
export interface BoxShow {
  stepId: string
  box: HighlightBox
  from: number
  to: number
}

export interface VoicePlacement {
  stepId: string
  /** Seconds into the new video where this step's voice starts. */
  at: number
  duration: number
}

export interface Cue {
  start: number
  end: number
  text: string
}

export interface Timeline {
  pieces: Piece[]
  boxes: BoxShow[]
  voices: VoicePlacement[]
  cues: Cue[]
  /** Length of the new video, in seconds. */
  duration: number
}

/**
 * Plans the new video. Steps play in recording order (by start time), whatever
 * their order in the editor, because the video is the recording itself.
 *
 * Each step with a voice works like this:
 *   1. the frame just before the click (PRE_CLICK seconds earlier) is shown with the red box,
 *   2. that frame is held (frozen) while the step's whole voice and subtitle play,
 *      plus a short pause (VOICE_BREATH),
 *   3. then the click and the rest of the step play until the next step. The box stays on for
 *      BOX_AFTER_CLICK seconds after the click, then disappears, because the clicked item often
 *      changes or goes away (a menu closes, a window opens).
 * So the viewer always hears what to click before seeing it happen.
 * A step without a voice just plays, with its box.
 * `voiceDurations` has the voice length per step id; steps without a voice are missing from it.
 */
export function buildTimeline(steps: TimelineStep[], voiceDurations: Map<string, number>, videoDuration: number): Timeline {
  const total = Math.max(0, videoDuration)
  const sorted = [...steps].sort((a, b) => a.start_time - b.start_time)
  // Where each step's piece begins: just before its click, so the frozen frame shows the screen before the click.
  const cuts = sorted.map((s) => Math.max(0, s.start_time - PRE_CLICK))
  const pieces: Piece[] = []
  const boxes: BoxShow[] = []
  const voices: VoicePlacement[] = []
  const cues: Cue[] = []
  let cursor = 0 // seconds in the recording
  let out = 0 // seconds in the new video

  const add = (srcStart: number, srcEnd: number, freeze: number, stepId: string | null): void => {
    pieces.push({ srcStart: r3(srcStart), srcEnd: r3(srcEnd), freeze: r3(freeze), stepId, outStart: r3(out) })
    out += freeze + (srcEnd - srcStart)
  }

  sorted.forEach((step, i) => {
    if (total < MIN_PIECE) return
    let start = clamp(cuts[i], cursor, total)
    // A step ends at its own end time, but never after the next step's piece begins.
    const nextCut = i + 1 < sorted.length ? cuts[i + 1] : total
    const end = clamp(Math.min(step.end_time, nextCut), start, total)
    // Play the gap before this step, if any, without a box.
    if (start - cursor >= 0.001) add(cursor, start, 0, null)
    // A very short step still needs a frame to freeze on: borrow a moment from before it.
    if (end - start < MIN_PIECE) start = Math.max(0, end - MIN_PIECE)
    if (end - start < 0.001) return

    const voice = voiceDurations.get(step.id) ?? 0
    // Hold the frame before the click for the whole voice, then a short pause.
    const freeze = voice > 0 ? voice + VOICE_BREATH : 0
    const stepOut = out
    // The click, counted from the start of this piece: after the freeze, and a moment into the piece.
    const clickAt = freeze + clamp(step.start_time, start, end) - start
    const boxUntil = Math.min(freeze + (end - start), clickAt + BOX_AFTER_CLICK)
    add(start, end, freeze, step.id)
    if (boxShown(step)) boxes.push({ stepId: step.id, box: step.highlight_box, from: r3(stepOut), to: r3(stepOut + boxUntil) })
    if (voice > 0) {
      voices.push({ stepId: step.id, at: r3(stepOut), duration: r3(voice) })
      cues.push(...captionCues(step.narration_text, stepOut, voice))
    }
    cursor = end
  })
  if (total - cursor >= 0.001) add(cursor, total, 0, null)
  return { pieces, boxes, voices, cues, duration: r3(out) }
}

/**
 * Plans the video for a project that uses your own recorded voice (my_voice.wav, lined up
 * with the recording). Nothing is frozen or cut: you spoke while you clicked, so the
 * recording and your voice play straight through, together.
 * Each step's red box shows from shortly before its click until half a second after it.
 * `cues` are the subtitles: from speech-to-text, or else from the steps' voice text.
 */
export function buildMyVoiceTimeline(steps: TimelineStep[], videoDuration: number, cues: Cue[]): Timeline {
  const total = r3(Math.max(0, videoDuration))
  const sorted = [...steps].sort((a, b) => a.start_time - b.start_time)
  const boxes: BoxShow[] = []
  let previousTo = 0
  for (const step of sorted) {
    if (!boxShown(step)) continue
    const click = clamp(step.start_time, 0, total)
    const from = Math.max(previousTo, click - BOX_BEFORE_CLICK_MY_VOICE)
    const to = Math.min(total, click + BOX_AFTER_CLICK)
    if (to - from < 0.05) continue
    boxes.push({ stepId: step.id, box: step.highlight_box, from: r3(from), to: r3(to) })
    previousTo = to
  }
  return {
    pieces: total > 0 ? [{ srcStart: 0, srcEnd: total, freeze: 0, stepId: null, outStart: 0 }] : [],
    boxes,
    voices: total > 0 ? [{ stepId: MY_VOICE_ID, at: 0, duration: total }] : [],
    cues,
    duration: total
  }
}

/** Subtitles from each step's voice text, shown from its click to the next step (used when there is no speech-to-text). */
export function stepTextCues(steps: TimelineStep[], videoDuration: number): Cue[] {
  const cues: Cue[] = []
  for (const step of [...steps].sort((a, b) => a.start_time - b.start_time)) {
    const start = clamp(step.start_time, 0, videoDuration)
    const end = clamp(step.end_time, start, videoDuration)
    cues.push(...captionCues(step.narration_text, start, end - start))
  }
  return cues
}

/**
 * Splits narration into subtitle chunks of at most `maxLines` lines of about
 * `maxChars` characters. A chunk also ends after a full stop, so sentences start fresh.
 */
export function splitCaption(text: string, maxChars = 42, maxLines = 2): string[] {
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?]["')]?) /).filter(Boolean)
  const chunks: string[] = []
  for (const sentence of sentences) {
    const lines: string[] = []
    let line = ''
    for (const word of sentence.split(' ')) {
      if (line && line.length + 1 + word.length > maxChars) {
        lines.push(line)
        line = word
      } else {
        line = line ? `${line} ${word}` : word
      }
    }
    if (line) lines.push(line)
    for (let i = 0; i < lines.length; i += maxLines) chunks.push(lines.slice(i, i + maxLines).join('\n'))
  }
  return chunks
}

/** Spreads a step's subtitle chunks over its voice, longer chunks getting more time. */
export function captionCues(text: string, start: number, duration: number): Cue[] {
  const chunks = splitCaption(text)
  if (chunks.length === 0 || duration <= 0) return []
  const weights = chunks.map((c) => Math.max(1, c.replace(/\n/g, ' ').length))
  const sum = weights.reduce((a, b) => a + b, 0)
  const cues: Cue[] = []
  let t = start
  chunks.forEach((c, i) => {
    const end = i === chunks.length - 1 ? start + duration : t + (duration * weights[i]) / sum
    cues.push({ start: r3(t), end: r3(end), text: c })
    t = end
  })
  return cues
}

/** 3725.5 → "01:02:05,500" */
export function formatSrtTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000))
  const p = (n: number, w = 2): string => String(n).padStart(w, '0')
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`
}

/** The text of a .srt subtitle file. */
export function buildSrt(cues: Cue[]): string {
  return cues.map((c, i) => `${i + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text}\n`).join('\n')
}

/** The highlight box kept inside the video frame, in whole pixels. */
function boxInFrame(box: HighlightBox, frame: Size): HighlightBox {
  const x = Math.round(clamp(box.x, 0, frame.width - 2))
  const y = Math.round(clamp(box.y, 0, frame.height - 2))
  const w = Math.round(clamp(box.w, 2, frame.width - x))
  const h = Math.round(clamp(box.h, 2, frame.height - y))
  return { x, y, w, h }
}

/**
 * The FFmpeg filter graph. Inputs are: 0 = the recording, 1 = silence,
 * 2 onwards = the voice files in the order of `timeline.voices` (for your own voice, just my_voice.wav).
 * Outputs are [vout] and [aout]. Subtitles are read from `srtFile` in FFmpeg's working folder.
 */
export function buildVideoFilter(timeline: Timeline, frame: Size, burnSubtitles: boolean, srtFile = SRT_FILE): string {
  const n = timeline.pieces.length
  const t = highlightThickness(frame)
  const parts: string[] = []
  const outs = timeline.pieces.map((_, i) => `[v${i}]`).join('')
  parts.push(`[0:v]split=${n}${outs}`)
  timeline.pieces.forEach((p, i) => {
    let chain = `[v${i}]trim=start=${f3(p.srcStart)}:end=${f3(p.srcEnd)},setpts=PTS-STARTPTS`
    if (p.freeze > 0) chain += `,tpad=start_mode=clone:start_duration=${f3(p.freeze)}`
    parts.push(`${chain},setsar=1[p${i}]`)
  })
  let video = `${timeline.pieces.map((_, i) => `[p${i}]`).join('')}concat=n=${n}:v=1:a=0,fps=${VIDEO_FPS},format=yuv420p`
  // Each red box is drawn only while it should be on screen ("enable", in seconds of the new video).
  for (const show of timeline.boxes) {
    const b = boxInFrame(show.box, frame)
    video += `,drawbox=x=${b.x}:y=${b.y}:w=${b.w}:h=${b.h}:color=${VIDEO_HIGHLIGHT_COLOR}@1.0:t=${t}:enable='gte(t,${f3(show.from)})*lt(t,${f3(show.to)})'`
  }
  if (burnSubtitles) {
    video += `,subtitles=filename=${srtFile}:force_style='FontName=Arial,FontSize=15,PrimaryColour=&H00FFFFFF,OutlineColour=&H80000000,BorderStyle=3,Outline=2,Shadow=0,MarginV=16'`
  }
  parts.push(`${video}[vout]`)

  const voiceLabels: string[] = []
  timeline.voices.forEach((v, i) => {
    const ms = Math.round(v.at * 1000)
    parts.push(`[${i + 2}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=delays=${ms}:all=1[a${i}]`)
    voiceLabels.push(`[a${i}]`)
  })
  parts.push(`[1:a]atrim=end=${f3(timeline.duration)}[sil]`)
  parts.push(`[sil]${voiceLabels.join('')}amix=inputs=${voiceLabels.length + 1}:duration=first:normalize=0:dropout_transition=0[aout]`)
  return parts.join(';\n') + '\n'
}

/**
 * How to hand FFmpeg the filter file. FFmpeg 7 and later use "-/filter_complex file";
 * older versions use "-filter_complex_script file". Development builds ("N-...") are new.
 */
export function filterScriptArgs(ffmpegVersion: string, file: string): string[] {
  const major = /^(\d+)\./.exec(ffmpegVersion)?.[1]
  if (major !== undefined && Number(major) < 7) return ['-filter_complex_script', file]
  return ['-/filter_complex', file]
}

/** Reads "1920x1080" from the video stream line of FFmpeg's description of a file. */
export function parseVideoSize(stderr: string): Size | null {
  const line = /Stream #\d+:\d+[^\n]*Video:[^\n]*/.exec(stderr)?.[0]
  if (!line) return null
  const m = /[ ,](\d{2,5})x(\d{2,5})(?=[ ,[]|$)/.exec(line)
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null
}

/** Reads how far FFmpeg has got, in seconds, from a "-progress" line such as "out_time_us=1500000". */
export function parseProgressSeconds(line: string): number | null {
  const m = /^out_time_(?:us|ms)=(\d+)/.exec(line.trim())
  return m ? Number(m[1]) / 1_000_000 : null
}

function f3(n: number): string {
  return (Math.round(n * 1000) / 1000).toFixed(3)
}

function r3(n: number): number {
  return Math.round(n * 1000) / 1000
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), Math.max(min, max))
}

// ---------- Slideshow (Phase 9: imported Word/PowerPoint guides) ----------

/** The picture shows this long before the voice starts, in seconds. */
export const SLIDE_LEAD = 0.5
/** How long a step without voice text stays on screen, in seconds. */
export const SILENT_SLIDE_SECONDS = 4
/** The slideshow video's size. Each picture is fitted inside it, on white. */
export const SLIDESHOW_SIZE: Size = { width: 1920, height: 1080 }

export interface Slide {
  stepId: string
  /** Seconds into the video where this picture appears. */
  at: number
  duration: number
}

export interface SlideshowTimeline {
  slides: Slide[]
  voices: VoicePlacement[]
  cues: Cue[]
  duration: number
}

/**
 * Plans a slideshow: the steps in the editor's order, one picture each. A picture shows
 * for a moment, then its voice and subtitles play, then a short pause before the next.
 * `voiceDurations` has the voice length per step id; steps without a voice are missing from it.
 */
export function buildSlideshowTimeline(steps: Pick<Step, 'id' | 'narration_text'>[], voiceDurations: Map<string, number>): SlideshowTimeline {
  const slides: Slide[] = []
  const voices: VoicePlacement[] = []
  const cues: Cue[] = []
  let out = 0
  for (const step of steps) {
    const voice = voiceDurations.get(step.id) ?? 0
    const duration = voice > 0 ? SLIDE_LEAD + voice + VOICE_BREATH : SILENT_SLIDE_SECONDS
    slides.push({ stepId: step.id, at: r3(out), duration: r3(duration) })
    if (voice > 0) {
      voices.push({ stepId: step.id, at: r3(out + SLIDE_LEAD), duration: r3(voice) })
      cues.push(...captionCues(step.narration_text, out + SLIDE_LEAD, voice))
    }
    out += r3(duration)
  }
  return { slides, voices, cues, duration: r3(out) }
}

/**
 * The FFmpeg filter graph for a slideshow. Inputs are: 0 to n-1 = one picture per slide
 * (each already looped for its duration), n = silence, n+1 onwards = the voice files in
 * the order of `timeline.voices`. Outputs are [vout] and [aout].
 */
export function buildSlideshowFilter(timeline: SlideshowTimeline, frame: Size, burnSubtitles: boolean, srtFile = SRT_FILE): string {
  const n = timeline.slides.length
  const { width: w, height: h } = frame
  const parts: string[] = []
  timeline.slides.forEach((_, i) => {
    parts.push(
      `[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=white,setsar=1,fps=${VIDEO_FPS},format=yuv420p[s${i}]`
    )
  })
  let video = `${timeline.slides.map((_, i) => `[s${i}]`).join('')}concat=n=${n}:v=1:a=0`
  if (burnSubtitles) {
    video += `,subtitles=filename=${srtFile}:force_style='FontName=Arial,FontSize=15,PrimaryColour=&H00FFFFFF,OutlineColour=&H80000000,BorderStyle=3,Outline=2,Shadow=0,MarginV=16'`
  }
  parts.push(`${video}[vout]`)
  const voiceLabels: string[] = []
  timeline.voices.forEach((v, i) => {
    parts.push(`[${n + 1 + i}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=delays=${Math.round(v.at * 1000)}:all=1[a${i}]`)
    voiceLabels.push(`[a${i}]`)
  })
  parts.push(`[${n}:a]atrim=end=${f3(timeline.duration)}[sil]`)
  parts.push(`[sil]${voiceLabels.join('')}amix=inputs=${voiceLabels.length + 1}:duration=first:normalize=0:dropout_transition=0[aout]`)
  return parts.join(';\n') + '\n'
}
