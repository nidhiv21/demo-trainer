import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import type { ProjectFile } from '@shared/project'
import { buildGuideDocx, buildSlidesPptx, type StepImages } from './exportDocs'
import { GuideReadError, readDocx, readPptx } from './importReader'

// A valid 1×1 PNG, standing in for a screenshot.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64')

const step = (id: string, title: string, description: string, narration: string): ProjectFile['steps'][number] => ({
  id,
  title,
  description,
  screenshot: `screenshots/${id}.png`,
  highlight_box: { x: 100, y: 100, w: 160, h: 60 },
  narration_text: narration,
  start_time: 0,
  end_time: 1,
  needs_text: false
})

const project: ProjectFile = {
  schema_version: 1,
  title: 'How to save a file in Notepad',
  video: 'recording.mp4',
  voice_source: 'ai',
  steps: [
    step('step-aaaa', 'Open the File menu', 'Click File in the top-left corner.', 'First, click File at the top left.'),
    step('step-bbbb', 'Save the file', 'Click Save.', 'Now click Save to keep your work.')
  ]
}
const images: StepImages = new Map(project.steps.map((s) => [s.id, { plainPng: PNG, highlightedPng: PNG, width: 1920, height: 1080 }]))

// Demo Trainer's own Word and PowerPoint exports are real Office files: importing them
// must give back the same steps.
describe('importing Office files', () => {
  it('reads a PowerPoint: slide title, text, speaker notes and picture; the cover slide gives the title', async () => {
    const guide = await readPptx(await buildSlidesPptx(project, images))
    expect(guide.title).toBe('How to save a file in Notepad')
    expect(guide.notes).toEqual([])
    expect(guide.steps.map((s) => [s.title, s.description, s.narration_text])).toEqual([
      ['Open the File menu', 'Click File in the top-left corner.', 'First, click File at the top left.'],
      ['Save the file', 'Click Save.', 'Now click Save to keep your work.']
    ])
    for (const s of guide.steps) {
      expect(s.image.part).toMatch(/^ppt\/media\//)
      expect(s.image.data.equals(PNG)).toBe(true)
    }
  })

  it('reads a Word guide: one step per picture, with the heading as the title', async () => {
    // Real screenshots are big; the 1×1 test PNG is shown at its fitted size, which is fine.
    const guide = await readDocx(await buildGuideDocx(project, images))
    expect(guide.title).toBe('How to save a file in Notepad')
    expect(guide.steps.map((s) => [s.title, s.description, s.narration_text])).toEqual([
      ['Open the File menu', 'Click File in the top-left corner.', 'Click File in the top-left corner.'],
      ['Save the file', 'Click Save.', 'Click Save.']
    ])
    expect(guide.steps.every((s) => s.image.data.equals(PNG))).toBe(true)
  })

  it('explains files that are not Office files', async () => {
    await expect(readDocx(Buffer.from('not a zip'))).rejects.toBeInstanceOf(GuideReadError)
    const zip = new JSZip()
    zip.file('hello.txt', 'hi')
    const notWord = await zip.generateAsync({ type: 'nodebuffer' })
    await expect(readDocx(notWord)).rejects.toThrow(/isn't a Word document/)
    await expect(readPptx(notWord)).rejects.toThrow(/isn't a PowerPoint/)
  })
})
