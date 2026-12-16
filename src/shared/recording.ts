// Pure helpers for the recorder: time maths, coordinates, names, parsing.
// No Node or Electron imports here, so this file is easy to unit test.

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type MouseButton = 'left' | 'right' | 'middle' | 'other'

/** One raw click as the click hook saw it (screen pixels, wall-clock time). */
export interface RawClick {
  /** Milliseconds since 1970 (Date.now()). */
  epochMs: number
  /** Physical screen pixels (virtual desktop coordinates). */
  screenX: number
  screenY: number
  button: MouseButton
  /** 1 for a single click, 2 for the second press of a double-click. */
  clickCount: number
}

/** One click as written to events.json. */
export interface ClickEvent {
  index: number
  /** Seconds from the start of recording.mp4. */
  time: number
  /** Pixels in the recording's own coordinates (0,0 = top-left of the video). */
  x: number
  y: number
  button: MouseButton
  click_count: number
  /** Seconds into the video where the screenshot was taken. */
  screenshot_time: number
  /** Relative path, e.g. "screenshots/click_001.png". */
  screenshot: string
}

export interface EventsFile {
  schema_version: 1
  created_at: string
  video: string
  video_size: { width: number; height: number }
  duration: number
  screenshot_offset: number
  /** Relative path to your recorded voice ("my_voice.wav"), lined up with the video. Only when "Record my voice" was on. */
  my_voice?: string
  clicks: ClickEvent[]
}

/** How far before each click the screenshot is taken, in seconds. */
export const SCREENSHOT_OFFSET_SECONDS = 0.1

/** uiohook button numbers to names. */
export function buttonName(button: unknown): MouseButton {
  switch (button) {
    case 1:
      return 'left'
    case 2:
      return 'right'
    case 3:
      return 'middle'
    default:
      return 'other'
  }
}

/** Converts a wall-clock click time into seconds from the start of the video. */
export function clickVideoTime(clickEpochMs: number, videoStartEpochSeconds: number): number {
  return round3(clickEpochMs / 1000 - videoStartEpochSeconds)
}

/** The moment just before the click, kept inside the video. */
export function screenshotTime(clickTime: number, duration: number, offset = SCREENSHOT_OFFSET_SECONDS): number {
  const latest = Math.max(0, duration - 0.05)
  return round3(Math.min(Math.max(0, clickTime - offset), latest))
}

export function pointInRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height
}

/** H.264 needs even width and height: drop the last pixel row/column if odd. */
export function evenCaptureRect(r: Rect): Rect {
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    width: Math.floor(Math.round(r.width) / 2) * 2,
    height: Math.floor(Math.round(r.height) / 2) * 2
  }
}

/**
 * Turns raw clicks into events.json clicks.
 * Drops clicks outside the recorded area, inside any ignore area (the Stop
 * button), and before or after the video.
 */
export function buildClickEvents(
  raw: RawClick[],
  opts: {
    videoStartEpochSeconds: number
    duration: number
    captureRect: Rect
    ignoreRects: Rect[]
    offset?: number
  }
): ClickEvent[] {
  const result: ClickEvent[] = []
  for (const click of raw) {
    if (!pointInRect(click.screenX, click.screenY, opts.captureRect)) continue
    if (opts.ignoreRects.some((r) => pointInRect(click.screenX, click.screenY, r))) continue
    const time = clickVideoTime(click.epochMs, opts.videoStartEpochSeconds)
    if (time < 0 || time > opts.duration) continue
    const index = result.length + 1
    result.push({
      index,
      time,
      x: click.screenX - opts.captureRect.x,
      y: click.screenY - opts.captureRect.y,
      button: click.button,
      click_count: click.clickCount,
      screenshot_time: screenshotTime(time, opts.duration, opts.offset),
      screenshot: screenshotPath(index)
    })
  }
  return result
}

/** "screenshots/click_001.png" (always forward slashes, always relative). */
export function screenshotPath(index: number): string {
  return `screenshots/click_${String(index).padStart(3, '0')}.png`
}

/** "2026-12-15_1030_demo", from local time. */
export function projectFolderName(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}_demo`
}

/** Finds a free name: "name", then "name_2", "name_3", ... */
export function uniqueName(base: string, exists: (name: string) => boolean): string {
  if (!exists(base)) return base
  for (let i = 2; ; i++) {
    const candidate = `${base}_${i}`
    if (!exists(candidate)) return candidate
  }
}

/** Reads "start: 1797327767.141384" from FFmpeg's gdigrab input description. */
export function parseFfmpegStartTime(stderr: string): number | null {
  const m = /Input #0, gdigrab[\s\S]*?start: (\d+(?:\.\d+)?)/.exec(stderr)
  return m ? Number(m[1]) : null
}

/** Reads "Duration: 00:01:02.34" from FFmpeg output, in seconds. */
export function parseFfmpegDuration(stderr: string): number | null {
  const m = /Duration: (\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(stderr)
  if (!m) return null
  return round3(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]))
}

/** Seconds as "m:ss" for display. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000
}
