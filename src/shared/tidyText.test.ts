import { describe, expect, it } from 'vitest'
import type { ProjectFile } from './project'
import { applyTidy, buildTidyPrompt, parseTidyAnswer } from './tidyText'

const step = (id: string, title: string, description: string, narration: string): ProjectFile['steps'][number] => ({
  id,
  title,
  description,
  screenshot: `screenshots/${id}.png`,
  highlight_box: { x: 1, y: 2, w: 3, h: 4 },
  narration_text: narration,
  start_time: 0,
  end_time: 1,
  needs_text: !title || !description || !narration,
  show_box: false
})

const project: ProjectFile = {
  schema_version: 1,
  title: 'guide v2 FINAL',
  video: '',
  voice_source: 'ai',
  source: 'import',
  imported_from: 'Guide.docx',
  steps: [step('step-aaaa', 'file', 'click file', 'click file'), step('step-bbbb', '', '', '')]
}

describe('Tidy the text with AI', () => {
  it('lists every step’s current text in the prompt', () => {
    const prompt = buildTidyPrompt(project)
    expect(prompt).toContain('imported from "Guide.docx"')
    expect(prompt).toContain('Step 1:\n  title: "file"')
    expect(prompt).toContain('Step 2:\n  title: ""')
    expect(prompt).toContain('from 1 to 2')
  })

  it('reads the answer, ignoring unknown and repeated step numbers', () => {
    const parsed = parseTidyAnswer(
      '```json\n{"title":"How to save","steps":[{"step":1,"title":"Open the File menu","description":"Click File.","narration_text":"Click File."},{"step":1,"title":"again"},{"step":9,"title":"nope"}]}\n```',
      2
    )
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.answer.steps.map((s) => s.step)).toEqual([1])
    expect(parseTidyAnswer('no json here', 2).ok).toBe(false)
    expect(parseTidyAnswer('{"steps":[{"step":5}]}', 2).ok).toBe(false)
  })

  it('changes only the text, keeping ids, pictures, boxes and order', () => {
    const tidied = applyTidy(project, {
      title: 'How to save',
      steps: [
        { step: 2, title: 'Save the file', description: 'Click Save.', narration_text: 'Now click Save.' },
        { step: 1, title: 'Open the File menu', description: '', narration_text: '' }
      ]
    })
    expect(tidied.title).toBe('How to save')
    expect(tidied.steps.map((s) => s.id)).toEqual(['step-aaaa', 'step-bbbb'])
    expect(tidied.steps[0]).toMatchObject({ title: 'Open the File menu', description: 'click file', narration_text: 'click file', show_box: false })
    expect(tidied.steps[1]).toMatchObject({ title: 'Save the file', needs_text: false, screenshot: 'screenshots/step-bbbb.png' })
  })
})
