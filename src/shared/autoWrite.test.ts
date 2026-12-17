import { describe, expect, it } from 'vitest'
import {
  aiImageSize,
  assembleProject,
  buildAutoWritePrompt,
  cleanGeminiKey,
  doubleClickPartners,
  drawClickRing,
  parseAiAnswer,
  type AiAnswer
} from './autoWrite'
import { validateProject } from './project'
import type { ClickEvent, EventsFile } from './recording'

function click(index: number, time: number, x: number, y: number, click_count = 1): ClickEvent {
  const n = String(index).padStart(3, '0')
  return { index, time, x, y, button: 'left', click_count, screenshot_time: time - 0.1, screenshot: `screenshots/click_${n}.png` }
}

// The test flow: text area, File, Save as, file-name box, Save, double-click a word, close.
const events: EventsFile = {
  schema_version: 1,
  created_at: '2026-12-16T10:00:00.000Z',
  video: 'recording.mp4',
  video_size: { width: 1920, height: 1080 },
  duration: 30,
  screenshot_offset: 0.1,
  clicks: [
    click(1, 2, 600, 500),
    click(2, 4, 20, 40),
    click(3, 5.5, 60, 120),
    click(4, 8, 900, 700),
    click(5, 11, 1500, 980),
    click(6, 15, 400, 300),
    click(7, 15.2, 402, 301, 2),
    click(8, 20, 1900, 10)
  ]
}

function counter(): () => number {
  let n = 0
  return () => (n++ % 7) / 7
}

const text = (t: string): Omit<AiAnswer['steps'][number], 'clicks'> => ({ title: t, description: `${t}.`, narration_text: `Now ${t}.` })

describe('double-clicks', () => {
  it('finds the second half of a double-click', () => {
    expect([...doubleClickPartners(events.clicks)]).toEqual([[7, 6]])
  })
  it('ignores clicks that are too far apart in time or space', () => {
    expect(doubleClickPartners([click(1, 1, 100, 100), click(2, 2, 100, 100, 2)]).size).toBe(0)
    expect(doubleClickPartners([click(1, 1, 100, 100), click(2, 1.2, 150, 100, 2)]).size).toBe(0)
  })
  it('keeps a triple-click pointing at its first click', () => {
    const triple = [click(1, 1, 100, 100), click(2, 1.2, 100, 100, 2), click(3, 1.4, 101, 100, 3)]
    expect([...doubleClickPartners(triple)]).toEqual([
      [2, 1],
      [3, 1]
    ])
  })
})

describe('the prompt', () => {
  it('lists every click, marks the double-click and asks for JSON', () => {
    const prompt = buildAutoWritePrompt(events, null)
    for (let i = 1; i <= 8; i++) expect(prompt).toContain(`Click ${i}:`)
    expect(prompt).toContain('second half of a double-click with click 6')
    expect(prompt).toContain('1920 x 1080')
    expect(prompt).toContain('"clicks"')
    expect(prompt).not.toContain('trainer said')
  })
  it('includes what the trainer said when there is a transcript', () => {
    const prompt = buildAutoWritePrompt(events, [{ start: 3.5, end: 5, text: 'Open the File menu' }])
    expect(prompt).toContain('3.5-5.0 s: Open the File menu')
  })
})

describe('reading the AI answer', () => {
  it('reads plain JSON', () => {
    const r = parseAiAnswer('{"title":"How to save","steps":[{"clicks":[1],"title":"Click","description":"Do it.","narration_text":"Now."}]}')
    expect(r).toEqual({ ok: true, answer: { title: 'How to save', steps: [{ clicks: [1], title: 'Click', description: 'Do it.', narration_text: 'Now.' }] } })
  })
  it('reads JSON inside ```json fences or with text around it', () => {
    expect(parseAiAnswer('```json\n{"title":"T","steps":[{"clicks":[2]}]}\n```').ok).toBe(true)
    expect(parseAiAnswer('Here you go: {"title":"T","steps":[{"clicks":3}]} Hope that helps!').ok).toBe(true)
  })
  it('tidies spaces and treats missing text as empty', () => {
    const r = parseAiAnswer('{"title":"  How   to  ","steps":[{"clicks":[1],"title":" Open \\n File "}]}')
    expect(r.ok && r.answer.title).toBe('How to')
    expect(r.ok && r.answer.steps[0]).toEqual({ clicks: [1], title: 'Open File', description: '', narration_text: '' })
  })
  it('refuses answers that are not usable', () => {
    expect(parseAiAnswer('Sorry, I cannot help').ok).toBe(false)
    expect(parseAiAnswer('[1,2]').ok).toBe(false)
    expect(parseAiAnswer('{"title":"T","steps":[]}').ok).toBe(false)
    expect(parseAiAnswer('{"title":"T","steps":[{"clicks":["one"]}]}').ok).toBe(false)
    expect(parseAiAnswer('{"title":"T","steps":[{"clicks":[1.5]}]}').ok).toBe(false)
  })
})

describe('building project.json from the answer', () => {
  const good: AiAnswer = {
    title: 'How to save a file in Notepad',
    steps: [
      { clicks: [1], ...text('Click in the text area') },
      { clicks: [2], ...text('Open the File menu') },
      { clicks: [3], ...text('Choose Save as') },
      { clicks: [4], ...text('Click the file name box') },
      { clicks: [5], ...text('Click Save') },
      { clicks: [6, 7], ...text('Double-click a word') },
      { clicks: [8], ...text('Close Notepad') }
    ]
  }

  it('makes a valid project with the double-click as one step', () => {
    const r = assembleProject(events, good, counter())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.project.steps).toHaveLength(7)
    expect(r.project.title).toBe('How to save a file in Notepad')
    expect(r.project.voice_source).toBe('ai')
    const dbl = r.project.steps[5]
    expect(dbl.screenshot).toBe('screenshots/click_006.png')
    expect(dbl.start_time).toBe(15)
    expect(dbl.end_time).toBe(20)
    expect(r.project.steps[6].end_time).toBe(30)
    expect(dbl.highlight_box).toEqual({ x: 320, y: 270, w: 160, h: 60 })
    expect(r.project.steps.every((s) => !s.needs_text)).toBe(true)
    expect(validateProject(r.project).ok).toBe(true)
    expect(new Set(r.project.steps.map((s) => s.id)).size).toBe(7)
  })

  it('joins a double-click the AI split into two steps', () => {
    const split: AiAnswer = { title: 'T', steps: [{ clicks: [6], ...text('A') }, { clicks: [7], ...text('B') }] }
    const r = assembleProject(events, split, counter())
    expect(r.ok && r.project.steps.map((s) => s.title)).toEqual(['A'])
  })

  it('drops clicks the AI left out, and ignores unknown or repeated click numbers', () => {
    const answer: AiAnswer = {
      title: '',
      steps: [
        { clicks: [2, 99], ...text('File') },
        { clicks: [2, 3], ...text('Save as') }
      ]
    }
    const r = assembleProject(events, answer, counter())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.project.title).toBe('Untitled demo')
    expect(r.project.steps.map((s) => [s.title, s.start_time, s.end_time])).toEqual([
      ['File', 4, 5.5],
      ['Save as', 5.5, 30]
    ])
  })

  it('puts the steps in time order even if the AI did not', () => {
    const answer: AiAnswer = { title: 'T', steps: [{ clicks: [5], ...text('Later') }, { clicks: [1], ...text('First') }] }
    const r = assembleProject(events, answer, counter())
    expect(r.ok && r.project.steps.map((s) => s.title)).toEqual(['First', 'Later'])
  })

  it('marks steps with missing text as needing text', () => {
    const answer: AiAnswer = { title: 'T', steps: [{ clicks: [1], title: 'Click', description: '', narration_text: 'Now.' }] }
    const r = assembleProject(events, answer, counter())
    expect(r.ok && r.project.steps[0].needs_text).toBe(true)
  })

  it('fails when no step uses a real click', () => {
    expect(assembleProject(events, { title: 'T', steps: [{ clicks: [42], ...text('X') }] }).ok).toBe(false)
  })

  it('uses "mine" when the voice was recorded', () => {
    const r = assembleProject({ ...events, my_voice: 'my_voice.wav' }, good, counter())
    expect(r.ok && r.project.voice_source).toBe('mine')
  })
})

describe('screenshots for the AI', () => {
  it('shrinks wide screenshots and keeps the shape', () => {
    expect(aiImageSize(1920, 1080)).toEqual({ width: 1280, height: 720 })
    expect(aiImageSize(1280, 1024)).toEqual({ width: 1280, height: 1024 })
    expect(aiImageSize(800, 600)).toEqual({ width: 800, height: 600 })
  })

  it('draws a red ring around the click and leaves the centre alone', () => {
    const w = 100
    const h = 100
    const px = new Uint8Array(w * h * 4)
    drawClickRing(px, w, h, 50, 50, 20, 4)
    const at = (x: number, y: number): number[] => [...px.slice((y * w + x) * 4, (y * w + x) * 4 + 4)]
    expect(at(70, 50)).toEqual([0, 0, 255, 255]) // on the ring (BGRA: red)
    expect(at(50, 50)).toEqual([0, 0, 0, 0]) // centre untouched
    expect(at(95, 95)).toEqual([0, 0, 0, 0]) // far away untouched
  })

  it('does not write outside the image at the edges', () => {
    const px = new Uint8Array(10 * 10 * 4)
    expect(() => drawClickRing(px, 10, 10, 0, 0, 22, 4)).not.toThrow()
    expect(px.length).toBe(400)
  })
})

describe('Gemini key format', () => {
  // Fake keys, made up for the test.
  const newStyle = 'AQ.FAKEtestKEY_0123456789-abcdefghijklmnop'
  const oldStyle = 'AIzaFAKEtestKEY0123456789abcdefghijk'
  it('accepts the newer "AQ." keys and the older "AIza" keys', () => {
    expect(cleanGeminiKey(newStyle)).toBe(newStyle)
    expect(cleanGeminiKey(oldStyle)).toBe(oldStyle)
  })
  it('removes spaces, line breaks and quotes picked up while copying', () => {
    expect(cleanGeminiKey(`  ${newStyle}\n`)).toBe(newStyle)
    expect(cleanGeminiKey(`AQ.FAKEtestKEY_01234\r\n56789-abcdefghijklmnop`)).toBe(newStyle)
    expect(cleanGeminiKey(`"${oldStyle}"`)).toBe(oldStyle)
  })
  it('refuses things that are not a key', () => {
    expect(cleanGeminiKey('')).toBeNull()
    expect(cleanGeminiKey('AQ.short')).toBeNull()
    expect(cleanGeminiKey('my key is AQ.FAKEtestKEY_0123456789!')).toBeNull()
    expect(cleanGeminiKey('https://aistudio.google.com/apikey')).toBeNull()
  })
})
