import { describe, expect, it } from 'vitest'
import {
  boxShown,
  buildQuickSteps,
  checkEventsFile,
  defaultHighlightBox,
  defaultProjectTitle,
  isImported,
  isSafeRelativePath,
  newStepId,
  parseJsonText,
  stepNeedsText,
  validateProject
} from './project'
import type { EventsFile } from './recording'

const events: EventsFile = {
  schema_version: 1,
  created_at: '2026-12-15T10:30:00.000Z',
  video: 'recording.mp4',
  video_size: { width: 1920, height: 1080 },
  duration: 20,
  screenshot_offset: 0.1,
  clicks: [
    { index: 1, time: 2, x: 100, y: 200, button: 'left', click_count: 1, screenshot_time: 1.9, screenshot: 'screenshots/click_001.png' },
    { index: 2, time: 5.5, x: 5, y: 1075, button: 'left', click_count: 1, screenshot_time: 5.4, screenshot: 'screenshots/click_002.png' },
    { index: 3, time: 9, x: 1919, y: 0, button: 'right', click_count: 1, screenshot_time: 8.9, screenshot: 'screenshots/click_003.png' }
  ]
}

function counter(): () => number {
  let n = 0
  return () => (n++ % 7) / 7
}

describe('highlight box', () => {
  it('centres a 160 x 60 box on the click', () => {
    expect(defaultHighlightBox(500, 400, { width: 1920, height: 1080 })).toEqual({ x: 420, y: 370, w: 160, h: 60 })
  })
  it('keeps the box inside the frame at the edges', () => {
    expect(defaultHighlightBox(5, 1075, { width: 1920, height: 1080 })).toEqual({ x: 0, y: 1020, w: 160, h: 60 })
    expect(defaultHighlightBox(1919, 0, { width: 1920, height: 1080 })).toEqual({ x: 1760, y: 0, w: 160, h: 60 })
  })
  it('shrinks the box for a tiny frame', () => {
    expect(defaultHighlightBox(10, 10, { width: 100, height: 40 })).toEqual({ x: 0, y: 0, w: 100, h: 40 })
  })
})

describe('step ids', () => {
  it('makes ids like step-a1b2 and avoids taken ones', () => {
    const always0 = (): number => 0
    expect(newStepId(new Set(), always0)).toBe('step-0000')
    let calls = 0
    const id = newStepId(new Set(['step-0000']), () => (calls++ === 0 ? 0 : 0.5))
    expect(id).toBe('step-8000')
  })
})

describe('Quick steps', () => {
  const project = buildQuickSteps(events, counter())

  it('makes one empty step per click', () => {
    expect(project.schema_version).toBe(1)
    expect(project.video).toBe('recording.mp4')
    expect(project.steps).toHaveLength(3)
    for (const step of project.steps) {
      expect([step.title, step.description, step.narration_text]).toEqual(['', '', ''])
      expect(step.needs_text).toBe(true)
      expect(step.id).toMatch(/^step-[0-9a-f]{4}$/)
    }
    expect(new Set(project.steps.map((s) => s.id)).size).toBe(3)
  })

  it('runs each step from its click to the next, and the last to the end of the video', () => {
    expect(project.steps.map((s) => [s.start_time, s.end_time])).toEqual([
      [2, 5.5],
      [5.5, 9],
      [9, 20]
    ])
  })

  it('uses the relative screenshot paths and click-centred boxes', () => {
    expect(project.steps.map((s) => s.screenshot)).toEqual(['screenshots/click_001.png', 'screenshots/click_002.png', 'screenshots/click_003.png'])
    expect(project.steps[0].highlight_box).toEqual({ x: 20, y: 170, w: 160, h: 60 })
  })

  it('passes its own validation', () => {
    const result = validateProject(JSON.parse(JSON.stringify(project)))
    expect(result.ok).toBe(true)
  })

  it('gives the project a readable default title', () => {
    expect(defaultProjectTitle(new Date(2026, 11, 15, 9, 5))).toBe('Demo recorded on 15 Dec 2026 at 09:05')
    expect(defaultProjectTitle(new Date('nonsense'))).toBe('Untitled demo')
  })
})

describe('relative paths', () => {
  it('accepts paths inside the folder', () => {
    expect(isSafeRelativePath('screenshots/click_001.png')).toBe(true)
    expect(isSafeRelativePath('recording.mp4')).toBe(true)
  })
  it('rejects full paths, backslashes and ..', () => {
    for (const p of ['C:\\Users\\x\\a.png', 'C:/a.png', '/a.png', '\\\\server\\a.png', 'screenshots\\a.png', '../a.png', 'a//b.png', '']) {
      expect(isSafeRelativePath(p), p).toBe(false)
    }
  })
})

describe('Quick steps and your recorded voice', () => {
  it('uses the AI voice when the recording has no voice of yours', () => {
    expect(buildQuickSteps(events, counter()).voice_source).toBe('ai')
  })
  it('uses your own voice when the recording has my_voice.wav', () => {
    expect(buildQuickSteps({ ...events, my_voice: 'my_voice.wav' }, counter()).voice_source).toBe('mine')
  })
  it('refuses an events.json whose voice path leaves the project folder', () => {
    expect(checkEventsFile({ ...events, my_voice: '../x.wav' })).toBeNull()
  })
})

describe('validateProject (Load steps)', () => {
  const good = {
    schema_version: 1,
    title: 'How to save a file in Notepad',
    video: 'recording.mp4',
    steps: [
      {
        id: 'step-a1b2',
        title: 'Open the File menu',
        description: 'Click File in the top-left corner.',
        screenshot: 'screenshots/click_002.png',
        highlight_box: { x: 10, y: 30, w: 160, h: 60 },
        narration_text: 'First, click File at the top left of the window.',
        start_time: 3.2,
        end_time: 5.8,
        needs_text: false
      }
    ]
  }
  const withStep = (changes: Record<string, unknown>): unknown => ({ ...good, steps: [{ ...good.steps[0], ...changes }] })

  it('accepts the format from PLAN.md', () => {
    const result = validateProject(good)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.project.steps[0].needs_text).toBe(false)
  })

  it('treats an older project.json without voice_source as the AI voice', () => {
    const result = validateProject(good)
    expect(result.ok && result.project.voice_source).toBe('ai')
  })

  it('keeps voice_source "mine" and refuses an unknown value', () => {
    const mine = validateProject({ ...good, voice_source: 'mine' })
    expect(mine.ok && mine.project.voice_source).toBe('mine')
    const bad = validateProject({ ...good, voice_source: 'robot' })
    expect(bad.ok).toBe(false)
  })

  it('recomputes needs_text from the text', () => {
    const result = validateProject(withStep({ narration_text: '  ', needs_text: false }))
    expect(result.ok && result.project.steps[0].needs_text).toBe(true)
    const filled = validateProject(withStep({ needs_text: true }))
    expect(filled.ok && filled.project.steps[0].needs_text).toBe(false)
  })

  it('treats missing text fields as empty', () => {
    const { title: _t, ...noTitle } = good.steps[0]
    const result = validateProject({ ...good, steps: [noTitle] })
    expect(result.ok && result.project.steps[0].title).toBe('')
    expect(result.ok && result.project.steps[0].needs_text).toBe(true)
  })

  it('rejects full paths in plain words', () => {
    const result = validateProject(withStep({ screenshot: 'C:\\Users\\Jane Doe\\shot.png' }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.problems[0]).toContain('Step 1')
  })

  it('rejects duplicate ids, bad boxes and bad times', () => {
    const dup = validateProject({ ...good, steps: [good.steps[0], good.steps[0]] })
    expect(!dup.ok && dup.problems.join(' ')).toContain('another step already uses')
    expect(validateProject(withStep({ highlight_box: { x: 1, y: 2, w: 0, h: 5 } })).ok).toBe(false)
    expect(validateProject(withStep({ highlight_box: { x: 1, y: 2 } })).ok).toBe(false)
    expect(validateProject(withStep({ start_time: 5, end_time: 4 })).ok).toBe(false)
    expect(validateProject(withStep({ start_time: '3' })).ok).toBe(false)
  })

  it('rejects files that are not projects', () => {
    expect(validateProject(null).ok).toBe(false)
    expect(validateProject([]).ok).toBe(false)
    expect(validateProject({ ...good, schema_version: 2 }).ok).toBe(false)
    expect(validateProject({ ...good, steps: [] }).ok).toBe(false)
    expect(validateProject({ ...good, video: 'C:\\x.mp4' }).ok).toBe(false)
  })
})

describe('reading files', () => {
  it('parses JSON with or without a byte-order mark', () => {
    expect(parseJsonText('\uFEFF{"a":1}')).toEqual({ ok: true, value: { a: 1 } })
    expect(parseJsonText('{oops').ok).toBe(false)
  })
  it('checks events.json', () => {
    expect(checkEventsFile(events)).not.toBeNull()
    expect(checkEventsFile({ ...events, clicks: [{ ...events.clicks[0], screenshot: 'C:\\a.png' }] })).toBeNull()
    expect(checkEventsFile({ clicks: [] })).toBeNull()
  })
  it('knows when a step needs text', () => {
    expect(stepNeedsText({ title: 'a', description: 'b', narration_text: 'c' })).toBe(false)
    expect(stepNeedsText({ title: 'a', description: '', narration_text: 'c' })).toBe(true)
  })
})

describe('imported projects (Phase 9)', () => {
  const importedStep = {
    id: 'step-1234',
    title: 'Open the menu',
    description: 'Click File.',
    screenshot: 'screenshots/image_001.png',
    highlight_box: { x: 880, y: 510, w: 160, h: 60 },
    narration_text: 'Click File.',
    start_time: 0,
    end_time: 1,
    needs_text: false,
    show_box: false
  }

  it('allows an empty video and keeps source, imported_from and show_box', () => {
    const result = validateProject({
      schema_version: 1,
      title: 'Guide',
      video: '',
      voice_source: 'mine',
      source: 'import',
      imported_from: 'C:\\Users\\Jane Doe\\Guide.docx',
      steps: [importedStep]
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.project.source).toBe('import')
    expect(result.project.imported_from).toBe('Guide.docx')
    expect(result.project.voice_source).toBe('ai')
    expect(result.project.steps[0].show_box).toBe(false)
    expect(Object.keys(result.project)).toEqual(['schema_version', 'title', 'video', 'voice_source', 'source', 'imported_from', 'steps'])
  })

  it('still needs a video for recordings, and checks the new fields', () => {
    expect(validateProject({ schema_version: 1, title: 'x', video: '', steps: [importedStep] }).ok).toBe(false)
    expect(validateProject({ schema_version: 1, title: 'x', video: '', source: 'word', steps: [importedStep] }).ok).toBe(false)
    expect(validateProject({ schema_version: 1, title: 'x', video: '', source: 'import', steps: [{ ...importedStep, show_box: 'no' }] }).ok).toBe(false)
  })

  it('leaves older projects without the new fields unchanged', () => {
    const { show_box: _hidden, ...oldStep } = importedStep
    const result = validateProject({ schema_version: 1, title: 'x', video: 'recording.mp4', steps: [oldStep] })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect('source' in result.project).toBe(false)
    expect('show_box' in result.project.steps[0]).toBe(false)
    expect(boxShown(result.project.steps[0])).toBe(true)
    expect(isImported(result.project)).toBe(false)
  })
})
