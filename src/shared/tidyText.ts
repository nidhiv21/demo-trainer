// Phase 9: "Tidy the text with AI" for imported guides. The prompt, reading the
// AI's answer, and putting the new text into the project. Pure logic only.
//
// The AI only rewrites text. The steps, their order, ids, pictures and boxes stay
// exactly as they are, so a confused answer can never break the project.
import { stepNeedsText, type ProjectFile } from './project'

export interface TidyStep {
  /** 1-based step number, as in the prompt. */
  step: number
  title: string
  description: string
  narration_text: string
}

export interface TidyAnswer {
  title: string
  steps: TidyStep[]
}

export function buildTidyPrompt(project: ProjectFile): string {
  const rows = project.steps
    .map(
      (s, i) =>
        `Step ${i + 1}:\n  title: ${JSON.stringify(s.title)}\n  instruction: ${JSON.stringify(s.description)}\n  voice: ${JSON.stringify(s.narration_text)}`
    )
    .join('\n')
  return `You tidy up an existing software training guide${project.imported_from ? ` (imported from "${project.imported_from}")` : ''} for beginners.

The guide is called ${JSON.stringify(project.title)} and has ${project.steps.length} steps. Images follow, one per step, in the same order, each labelled "Step N:". Each image is the screenshot for that step.

The current text of each step (it may be rough, incomplete, repeated or empty):
${rows}

Rewrite the text of EVERY step, keeping its meaning and any important details (names of buttons, menus, fields and values). Use the screenshot to fill gaps. Do not add, remove, merge or reorder steps.
- "title": short, starts with a verb, no full stop. Example: "Open the File menu".
- "description": one or two clear instructions naming what to click or type and where. Plain text, no Markdown. Example: "Click File in the top-left corner of the window."
- "narration_text": one or two friendly spoken sentences for a voice-over. Avoid symbols that sound odd when read aloud (such as "->", "e.g.", "&").

Also write a short project "title" for the whole guide, for example "How to save a file in Notepad".

Answer with JSON only, no other text, in exactly this shape, with one entry per step number from 1 to ${project.steps.length}:
{"title": "How to ...", "steps": [{"step": 1, "title": "...", "description": "...", "narration_text": "..."}]}`
}

export function parseTidyAnswer(text: string, stepCount: number): { ok: true; answer: TidyAnswer } | { ok: false; problem: string } {
  const value = extractJson(text)
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, problem: 'The answer was not a JSON object.' }
  const v = value as Record<string, unknown>
  if (!Array.isArray(v.steps) || v.steps.length === 0) return { ok: false, problem: 'The answer had no steps.' }
  const steps: TidyStep[] = []
  const seen = new Set<number>()
  for (const [i, raw] of (v.steps as unknown[]).entries()) {
    if (typeof raw !== 'object' || raw === null) continue
    const s = raw as Record<string, unknown>
    // Without a step number, the position in the list counts.
    const n = Number.isInteger(s.step) ? (s.step as number) : i + 1
    if (n < 1 || n > stepCount || seen.has(n)) continue
    seen.add(n)
    steps.push({ step: n, title: clean(s.title), description: clean(s.description), narration_text: clean(s.narration_text) })
  }
  if (steps.length === 0) return { ok: false, problem: 'None of the steps matched a step number.' }
  return { ok: true, answer: { title: clean(v.title), steps } }
}

/** Puts the AI's text into the project. Empty answers keep the old text; nothing else changes. */
export function applyTidy(project: ProjectFile, answer: TidyAnswer): ProjectFile {
  const byNumber = new Map(answer.steps.map((s) => [s.step, s]))
  return {
    ...project,
    title: answer.title || project.title,
    steps: project.steps.map((step, i) => {
      const t = byNumber.get(i + 1)
      if (!t) return step
      const next = {
        ...step,
        title: t.title || step.title,
        description: t.description || step.description,
        narration_text: t.narration_text || step.narration_text
      }
      next.needs_text = stepNeedsText(next)
      return next
    })
  }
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

function clean(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
}
