// Auto-write (Phase 7): the prompt sent to the AI, reading its answer, and
// turning that answer into a project.json. Pure logic, no Node or Electron.
//
// The AI only decides which clicks belong to each step and writes the text.
// Ids, times, screenshots and highlight boxes are worked out here, from
// events.json, so a confused AI answer can never produce a broken project.
import { defaultHighlightBox, newStepId, stepNeedsText, type ProjectFile, type Step } from './project'
import type { ClickEvent, EventsFile } from './recording'
import type { TranscriptSegment } from './transcript'

export type AiProvider = 'none' | 'gemini'

/** Google's alias for its current Flash model, which the free tier offers. */
export const DEFAULT_GEMINI_MODEL = 'gemini-flash-latest'

/**
 * Tidies a pasted Gemini key and checks it looks like one. Google's keys come in
 * more than one format (older ones start with "AIza", newer ones with "AQ."), so
 * this only checks the characters and length: Google itself says if a key is wrong.
 * Spaces and line breaks picked up while copying are removed.
 */
export function cleanGeminiKey(pasted: string): string | null {
  const key = pasted.replace(/\s+/g, '').replace(/^["']|["']$/g, '')
  return /^[A-Za-z0-9._\-]{20,500}$/.test(key) ? key : null
}

/** Two clicks count as one double-click when the second is this close in time and space. */
export const DOUBLE_CLICK_SECONDS = 0.6
export const DOUBLE_CLICK_PIXELS = 10

/** Screenshots sent to the AI are shrunk to at most this width. */
export const AI_IMAGE_MAX_WIDTH = 1280

export interface AiStep {
  /** Click numbers (the `index` in events.json) that make up this step. */
  clicks: number[]
  title: string
  description: string
  narration_text: string
}

export interface AiAnswer {
  title: string
  steps: AiStep[]
}

/**
 * For each click that is the second half of a double-click, the index of its first half.
 * Clicks must be sorted by time.
 */
export function doubleClickPartners(clicks: ClickEvent[]): Map<number, number> {
  const partners = new Map<number, number>()
  for (let i = 1; i < clicks.length; i++) {
    const a = clicks[i - 1]
    const b = clicks[i]
    if (
      b.click_count >= 2 &&
      b.button === a.button &&
      b.time - a.time <= DOUBLE_CLICK_SECONDS &&
      Math.abs(b.x - a.x) <= DOUBLE_CLICK_PIXELS &&
      Math.abs(b.y - a.y) <= DOUBLE_CLICK_PIXELS
    ) {
      // Point at the very first click of a run (a triple-click stays one step too).
      partners.set(b.index, partners.get(a.index) ?? a.index)
    }
  }
  return partners
}

/** The instructions sent to the AI, alongside one screenshot per click (in click order). */
export function buildAutoWritePrompt(events: EventsFile, transcript: TranscriptSegment[] | null): string {
  const clicks = sortedClicks(events)
  const partners = doubleClickPartners(clicks)
  const rows = clicks
    .map((c) => {
      const extra = partners.has(c.index) ? ` (second half of a double-click with click ${partners.get(c.index)})` : ''
      return `- Click ${c.index}: at ${c.time.toFixed(2)} s, ${c.button} button, position x=${c.x}, y=${c.y}${extra}`
    })
    .join('\n')
  const said =
    transcript && transcript.length > 0
      ? `\nWhat the trainer said while recording (times in seconds):\n${transcript
          .map((s) => `- ${s.start.toFixed(1)}-${s.end.toFixed(1)} s: ${s.text}`)
          .join('\n')}\nUse it to understand what each click was for, and write the narration close to the trainer's own words (cleaned up for a beginner).\n`
      : ''

  return `You turn a screen-recorded software demo into beginner-friendly training steps.

The video is ${events.video_size.width} x ${events.video_size.height} pixels and ${events.duration.toFixed(1)} seconds long.
There are ${clicks.length} clicks. Images follow, one per click, in the same order as the list below.
Each image shows the screen just BEFORE that click. A red ring marks where the mouse clicked.

Clicks:
${rows}
${said}
Decide the steps:
- Merge clicks that belong to one action into ONE step: a double-click (two quick clicks on the same spot) is one step, and repeated clicks on the same spot that do the same thing are one step.
- Drop accidental or empty clicks (blank areas, clicks that change nothing), or merge them into the next real step.
- A menu and then an item in it (for example File, then Save as) stays TWO steps.
- Keep the steps in time order. Do not invent steps that have no click. Use each click number at most once.

Write each step in plain US English for a beginner:
- "title": short, starts with a verb, no full stop. Example: "Open the File menu".
- "description": one clear instruction naming what to click and where. Plain text, no Markdown. Example: "Click File in the top-left corner of the Notepad window."
- "narration_text": one or two friendly spoken sentences. Avoid symbols that sound odd when read aloud (such as "->", "e.g.", "&"). Example: "First, click File at the top left of the window."

Also write a project "title": a short "How to ..." sentence for the whole demo, for example "How to save a file in Notepad".

Answer with JSON only, no other text, in exactly this shape:
{"title": "How to ...", "steps": [{"clicks": [1], "title": "...", "description": "...", "narration_text": "..."}]}`
}

/** Reads the AI's reply. Accepts JSON wrapped in ```json fences or surrounded by a little text. */
export function parseAiAnswer(text: string): { ok: true; answer: AiAnswer } | { ok: false; problem: string } {
  const value = extractJson(text)
  if (value === undefined) return { ok: false, problem: 'The answer was not JSON.' }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, problem: 'The answer was not a JSON object.' }
  const v = value as Record<string, unknown>
  if (!Array.isArray(v.steps) || v.steps.length === 0) return { ok: false, problem: 'The answer had no steps.' }
  const steps: AiStep[] = []
  for (const [i, raw] of (v.steps as unknown[]).entries()) {
    if (typeof raw !== 'object' || raw === null) return { ok: false, problem: `Step ${i + 1} was not an object.` }
    const s = raw as Record<string, unknown>
    const clicks = Array.isArray(s.clicks) ? s.clicks : typeof s.clicks === 'number' ? [s.clicks] : null
    if (!clicks || clicks.length === 0 || !clicks.every((c) => Number.isInteger(c))) {
      return { ok: false, problem: `Step ${i + 1} has no valid "clicks" list.` }
    }
    steps.push({
      clicks: clicks as number[],
      title: cleanText(s.title),
      description: cleanText(s.description),
      narration_text: cleanText(s.narration_text)
    })
  }
  return { ok: true, answer: { title: cleanText(v.title), steps } }
}

function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start < 0 || end <= start) return undefined
    try {
      return JSON.parse(trimmed.slice(start, end + 1))
    } catch {
      return undefined
    }
  }
}

function cleanText(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
}

/**
 * Builds project.json from the AI's grouping of clicks.
 * - Unknown click numbers and clicks already used by an earlier step are ignored.
 * - The two halves of a double-click always end up in the same step.
 * - Steps are put in time order; each runs from its first click to the next step's first click.
 */
export function assembleProject(
  events: EventsFile,
  answer: AiAnswer,
  random: () => number = Math.random
): { ok: true; project: ProjectFile } | { ok: false; problem: string } {
  const clicks = sortedClicks(events)
  const byIndex = new Map(clicks.map((c) => [c.index, c]))
  const partners = doubleClickPartners(clicks)

  // Which step each click belongs to (first step to claim a click wins).
  const owner = new Map<number, number>()
  answer.steps.forEach((step, s) => {
    for (const n of step.clicks) if (byIndex.has(n) && !owner.has(n)) owner.set(n, s)
  })
  // Keep double-clicks together: the second half joins the first half's step.
  for (const [second, first] of partners) {
    const firstOwner = owner.get(first)
    const secondOwner = owner.get(second)
    if (firstOwner !== undefined) owner.set(second, firstOwner)
    else if (secondOwner !== undefined) owner.set(first, secondOwner)
  }

  const groups = new Map<number, ClickEvent[]>()
  for (const c of clicks) {
    const s = owner.get(c.index)
    if (s === undefined) continue
    groups.set(s, [...(groups.get(s) ?? []), c])
  }
  const ordered = [...groups.entries()]
    .map(([s, cs]) => ({ ai: answer.steps[s], first: cs[0] }))
    .sort((a, b) => a.first.time - b.first.time)
  if (ordered.length === 0) return { ok: false, problem: 'None of the steps used a real click number.' }

  const taken = new Set<string>()
  const steps: Step[] = ordered.map(({ ai, first }, i) => {
    const id = newStepId(taken, random)
    taken.add(id)
    const next = ordered[i + 1]
    const step: Step = {
      id,
      title: ai.title,
      description: ai.description,
      screenshot: first.screenshot,
      highlight_box: defaultHighlightBox(first.x, first.y, events.video_size),
      narration_text: ai.narration_text,
      start_time: first.time,
      end_time: next ? next.first.time : Math.max(first.time, events.duration),
      needs_text: false
    }
    step.needs_text = stepNeedsText(step)
    return step
  })

  return {
    ok: true,
    project: {
      schema_version: 1,
      title: answer.title || 'Untitled demo',
      video: events.video,
      voice_source: events.my_voice ? 'mine' : 'ai',
      steps
    }
  }
}

function sortedClicks(events: EventsFile): ClickEvent[] {
  return [...events.clicks].sort((a, b) => a.time - b.time)
}

/** The size a screenshot is shrunk to before it is sent (never enlarged). */
export function aiImageSize(width: number, height: number, maxWidth = AI_IMAGE_MAX_WIDTH): { width: number; height: number } {
  if (width <= maxWidth) return { width, height }
  return { width: maxWidth, height: Math.max(1, Math.round((height * maxWidth) / width)) }
}

/**
 * Draws a red ring centred on (cx, cy) into a 32-bit BGRA bitmap (Windows' order),
 * so the AI can see where the click was. Changes `pixels` in place.
 */
export function drawClickRing(pixels: Uint8Array, width: number, height: number, cx: number, cy: number, radius = 22, thickness = 4): void {
  const outer = radius + thickness / 2
  const inner = radius - thickness / 2
  const x0 = Math.max(0, Math.floor(cx - outer))
  const x1 = Math.min(width - 1, Math.ceil(cx + outer))
  const y0 = Math.max(0, Math.floor(cy - outer))
  const y1 = Math.min(height - 1, Math.ceil(cy + outer))
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - cx, y - cy)
      if (d < inner || d > outer) continue
      const p = (y * width + x) * 4
      pixels[p] = 0 // blue
      pixels[p + 1] = 0 // green
      pixels[p + 2] = 255 // red
      pixels[p + 3] = 255 // alpha
    }
  }
}
