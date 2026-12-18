// project.json: types, Quick steps and validation.
// Pure logic only (no Node or Electron), so it is easy to unit test.
import type { ClickEvent, EventsFile } from './recording'

export interface HighlightBox {
  x: number
  y: number
  w: number
  h: number
}

export interface Step {
  /** Never changes, even when steps are reordered. */
  id: string
  title: string
  description: string
  /** Relative path, e.g. "screenshots/click_002.png". */
  screenshot: string
  /** In the recording's own pixels. */
  highlight_box: HighlightBox
  narration_text: string
  /** Seconds from the start of the video. */
  start_time: number
  end_time: number
  needs_text: boolean
  /** False hides the red box in the editor and every export. Missing means shown (older projects). */
  show_box?: boolean
}

/** Which voice the training video uses: your own recorded voice, or the Windows (AI) voice. */
export type VoiceSource = 'mine' | 'ai'

/** Where the steps came from: a screen recording (the default) or an imported Word/PowerPoint guide. */
export type ProjectSource = 'recording' | 'import'

export interface ProjectFile {
  schema_version: 1
  title: string
  /** Relative path to the video, normally "recording.mp4". */
  video: string
  /** Older project.json files don't have it; they count as "ai". */
  voice_source: VoiceSource
  /** Missing means "recording". An imported project has no video ("video": ""). */
  source?: ProjectSource
  /** For imported projects: the file name it came from, e.g. "Guide.docx" (no folder). */
  imported_from?: string
  steps: Step[]
}

/** True for a project made from a Word or PowerPoint guide (no recording). */
export function isImported(project: Pick<ProjectFile, 'source'>): boolean {
  return project.source === 'import'
}

/** True when the step's red box should be drawn. */
export function boxShown(step: Pick<Step, 'show_box'>): boolean {
  return step.show_box !== false
}

export const PROJECT_FILE = 'project.json'
export const DEFAULT_BOX_SIZE = { w: 160, h: 60 }

/** Grey hints shown in empty text fields. */
export const TEXT_HINTS = {
  title: 'Add a short title, e.g. Open the File menu',
  description: 'Describe what to click, e.g. Click the Save button',
  narration_text: 'Write what the voice says, e.g. Now click Save to keep your work.'
} as const

/** True when any of the three text fields is still empty. */
export function stepNeedsText(step: Pick<Step, 'title' | 'description' | 'narration_text'>): boolean {
  return [step.title, step.description, step.narration_text].some((t) => t.trim() === '')
}

/** A box of the default size centred on the click, kept inside the frame. */
export function defaultHighlightBox(x: number, y: number, frame: { width: number; height: number }): HighlightBox {
  const w = Math.min(DEFAULT_BOX_SIZE.w, frame.width)
  const h = Math.min(DEFAULT_BOX_SIZE.h, frame.height)
  return {
    x: clamp(Math.round(x - w / 2), 0, frame.width - w),
    y: clamp(Math.round(y - h / 2), 0, frame.height - h),
    w,
    h
  }
}

/** A new id like "step-a1b2" that isn't in `taken`. `random` returns 0..1. */
export function newStepId(taken: Set<string>, random: () => number = Math.random): string {
  for (;;) {
    const hex = Math.floor(random() * 0x10000)
      .toString(16)
      .padStart(4, '0')
    const id = `step-${hex}`
    if (!taken.has(id)) return id
  }
}

/** "Demo recorded on 15 Dec 2026 at 10:30" in local time. */
export function defaultProjectTitle(createdAt: Date): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const p = (n: number): string => String(n).padStart(2, '0')
  if (Number.isNaN(createdAt.getTime())) return 'Untitled demo'
  return `Demo recorded on ${createdAt.getDate()} ${months[createdAt.getMonth()]} ${createdAt.getFullYear()} at ${p(createdAt.getHours())}:${p(createdAt.getMinutes())}`
}

/**
 * Quick steps: one step per click, with empty text.
 * Each step runs from its click to the next click (the last one to the end of the video).
 */
export function buildQuickSteps(events: EventsFile, random: () => number = Math.random): ProjectFile {
  const taken = new Set<string>()
  const clicks: ClickEvent[] = [...events.clicks].sort((a, b) => a.time - b.time)
  const steps: Step[] = clicks.map((click, i) => {
    const id = newStepId(taken, random)
    taken.add(id)
    const next = clicks[i + 1]
    return {
      id,
      title: '',
      description: '',
      screenshot: click.screenshot,
      highlight_box: defaultHighlightBox(click.x, click.y, events.video_size),
      narration_text: '',
      start_time: click.time,
      end_time: next ? next.time : Math.max(click.time, events.duration),
      needs_text: true
    }
  })
  return {
    schema_version: 1,
    title: defaultProjectTitle(new Date(events.created_at)),
    video: events.video,
    // A recording made with "Record my voice" uses that voice unless you switch to the AI voice.
    voice_source: events.my_voice ? 'mine' : 'ai',
    steps
  }
}

/** True for a safe path inside the project folder, e.g. "screenshots/click_001.png". */
export function isSafeRelativePath(p: string): boolean {
  if (typeof p !== 'string' || p.trim() === '') return false
  if (/^[a-zA-Z]:/.test(p)) return false // C:\ or C:/
  if (p.startsWith('/') || p.startsWith('\\')) return false // /x, \\server
  if (p.includes('\\')) return false // keep forward slashes only
  return !p.split('/').some((part) => part === '..' || part === '')
}

export type ValidationResult =
  | { ok: true; project: ProjectFile; warnings: string[] }
  | { ok: false; problems: string[] }

/**
 * Checks a parsed project.json. Problems stop loading; each one is written in
 * plain words. `needs_text` is recomputed from the text, so the badge is always right.
 */
export function validateProject(data: unknown): ValidationResult {
  const problems: string[] = []
  const warnings: string[] = []
  if (!isObject(data)) return { ok: false, problems: ['project.json does not contain a project (it should start with { ).'] }

  if (data.schema_version !== 1) {
    problems.push(`"schema_version" should be 1, but it is ${JSON.stringify(data.schema_version)}.`)
  }
  const title = typeof data.title === 'string' ? data.title : ''
  if (typeof data.title !== 'string') warnings.push('The project has no title.')
  let source: ProjectSource | undefined
  if (data.source !== undefined) {
    if (data.source === 'recording' || data.source === 'import') source = data.source
    else problems.push(`"source" should be "recording" or "import", but it is ${JSON.stringify(data.source)}.`)
  }
  // An imported guide has no recording, so its "video" is empty.
  const noVideoAllowed = source === 'import' && data.video === ''
  if (!noVideoAllowed && (typeof data.video !== 'string' || !isSafeRelativePath(data.video))) {
    problems.push('"video" must be a path inside the project folder, such as "recording.mp4".')
  }
  let importedFrom: string | undefined
  if (data.imported_from !== undefined) {
    if (typeof data.imported_from === 'string') importedFrom = data.imported_from.split(/[\\/]/).pop()
    else problems.push('"imported_from" must be text.')
  }
  let voiceSource: VoiceSource = 'ai'
  if (data.voice_source !== undefined) {
    if (data.voice_source === 'mine' || data.voice_source === 'ai') voiceSource = data.voice_source
    else problems.push(`"voice_source" should be "mine" or "ai", but it is ${JSON.stringify(data.voice_source)}.`)
  }
  if (!Array.isArray(data.steps)) {
    problems.push('"steps" must be a list of steps.')
    return { ok: false, problems }
  }
  if (data.steps.length === 0) problems.push('The project has no steps.')

  const ids = new Set<string>()
  const steps: Step[] = []
  data.steps.forEach((raw: unknown, i: number) => {
    const n = i + 1
    const where = `Step ${n}`
    if (!isObject(raw)) {
      problems.push(`${where} is not a step.`)
      return
    }
    const before = problems.length
    const id = raw.id
    if (typeof id !== 'string' || id.trim() === '') problems.push(`${where} has no "id".`)
    else if (ids.has(id)) problems.push(`${where} uses the id "${id}", which another step already uses. Ids must be unique.`)
    else ids.add(id)

    for (const field of ['title', 'description', 'narration_text'] as const) {
      if (raw[field] !== undefined && typeof raw[field] !== 'string') problems.push(`${where}: "${field}" must be text.`)
    }
    if (typeof raw.screenshot !== 'string' || !isSafeRelativePath(raw.screenshot)) {
      problems.push(
        `${where}: "screenshot" must be a path inside the project folder with forward slashes, such as "screenshots/click_001.png" (not C:\\...).`
      )
    }
    const box = raw.highlight_box
    if (!isObject(box) || !['x', 'y', 'w', 'h'].every((k) => isFiniteNumber(box[k]))) {
      problems.push(`${where}: "highlight_box" must have the numbers x, y, w and h.`)
    } else if ((box.w as number) <= 0 || (box.h as number) <= 0) {
      problems.push(`${where}: the highlight box width and height must be bigger than 0.`)
    }
    if (raw.show_box !== undefined && typeof raw.show_box !== 'boolean') problems.push(`${where}: "show_box" must be true or false.`)
    if (!isFiniteNumber(raw.start_time) || !isFiniteNumber(raw.end_time)) {
      problems.push(`${where}: "start_time" and "end_time" must be numbers of seconds.`)
    } else if ((raw.start_time as number) < 0 || (raw.end_time as number) < (raw.start_time as number)) {
      problems.push(`${where}: "end_time" must not be before "start_time", and times can't be negative.`)
    }
    if (problems.length > before) return

    const b = box as Record<string, number>
    const step: Step = {
      id: id as string,
      title: typeof raw.title === 'string' ? raw.title : '',
      description: typeof raw.description === 'string' ? raw.description : '',
      screenshot: raw.screenshot as string,
      highlight_box: { x: b.x, y: b.y, w: b.w, h: b.h },
      narration_text: typeof raw.narration_text === 'string' ? raw.narration_text : '',
      start_time: raw.start_time as number,
      end_time: raw.end_time as number,
      needs_text: false
    }
    if (typeof raw.show_box === 'boolean') step.show_box = raw.show_box
    step.needs_text = stepNeedsText(step)
    steps.push(step)
  })

  if (problems.length > 0) return { ok: false, problems }
  const project: ProjectFile = {
    schema_version: 1,
    title,
    video: data.video as string,
    // An imported guide has no recording of your voice.
    voice_source: source === 'import' ? 'ai' : voiceSource,
    ...(source ? { source } : {}),
    ...(importedFrom !== undefined ? { imported_from: importedFrom } : {}),
    steps
  }
  return { ok: true, project, warnings }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), Math.max(min, max))
}

/** Checks a parsed events.json enough to make Quick steps from it. Returns null if it isn't usable. */
export function checkEventsFile(data: unknown): EventsFile | null {
  if (!isObject(data) || !Array.isArray(data.clicks)) return null
  const size = data.video_size
  if (!isObject(size) || !isFiniteNumber(size.width) || !isFiniteNumber(size.height)) return null
  if (!isFiniteNumber(data.duration) || typeof data.video !== 'string' || !isSafeRelativePath(data.video)) return null
  if (data.my_voice !== undefined && (typeof data.my_voice !== 'string' || !isSafeRelativePath(data.my_voice))) return null
  for (const c of data.clicks as unknown[]) {
    if (!isObject(c) || !isFiniteNumber(c.time) || !isFiniteNumber(c.x) || !isFiniteNumber(c.y)) return null
    if (typeof c.screenshot !== 'string' || !isSafeRelativePath(c.screenshot)) return null
  }
  return data as unknown as EventsFile
}

/** Parses JSON text written by any editor (a leading byte-order mark is fine). */
export function parseJsonText(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text.replace(/^﻿/, '')) }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
