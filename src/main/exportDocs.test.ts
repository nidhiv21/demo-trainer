import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import type { ProjectFile } from '@shared/project'
import { buildGuideDocx, buildSlidesPptx, type StepImages } from './exportDocs'

// A valid 1×1 PNG, standing in for a 1920×1080 screenshot.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64')

const project: ProjectFile = {
  schema_version: 1,
  title: 'How to save a file in Notepad',
  video: 'recording.mp4',
  voice_source: 'ai',
  steps: [
    {
      id: 'step-aaaa',
      title: 'Open the File menu',
      description: 'Click File in the top-left corner.',
      screenshot: 'screenshots/click_001.png',
      highlight_box: { x: 960, y: 540, w: 160, h: 60 },
      narration_text: 'First, click File at the top left.',
      start_time: 1,
      end_time: 2,
      needs_text: false
    },
    {
      id: 'step-bbbb',
      title: '',
      description: '',
      screenshot: 'screenshots/click_002.png',
      highlight_box: { x: 0, y: 0, w: 160, h: 60 },
      narration_text: '',
      start_time: 2,
      end_time: 3,
      needs_text: true
    }
  ]
}

const images: StepImages = new Map([['step-aaaa', { plainPng: PNG, highlightedPng: PNG, width: 1920, height: 1080 }]])

async function unzip(buf: Buffer): Promise<JSZip> {
  return JSZip.loadAsync(buf)
}

describe('buildGuideDocx', () => {
  it('writes a Word file with the title, numbered steps, instruction and screenshot', async () => {
    const zip = await unzip(await buildGuideDocx(project, images))
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).toContain('How to save a file in Notepad')
    expect(xml).toContain('Step 1: Open the File menu')
    expect(xml).toContain('Click File in the top-left corner.')
    expect(xml).toContain('Step 2') // empty title still gets a heading
    expect(xml).toContain('(Screenshot missing)')
    expect(Object.keys(zip.files).some((f) => f.startsWith('word/media/') && f.endsWith('.png'))).toBe(true)
  })
})

describe('buildSlidesPptx', () => {
  it('makes a cover slide plus one slide per step', async () => {
    const zip = await unzip(await buildSlidesPptx(project, images))
    const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    expect(slides).toHaveLength(3)
  })

  it('puts the highlight as its own rectangle shape, and the narration in the notes', async () => {
    const zip = await unzip(await buildSlidesPptx(project, images))
    const slide2 = await zip.file('ppt/slides/slide2.xml')!.async('string')
    expect(slide2).toContain('Step 1: Open the File menu')
    expect(slide2).toContain('Click File in the top-left corner.')
    expect(slide2).toContain('<p:pic>')
    expect(slide2).toMatch(/name="Highlight"/)
    expect(slide2).toContain('prstGeom prst="rect"')
    const notes = Object.keys(zip.files).filter((f) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(f))
    const allNotes = (await Promise.all(notes.map((f) => zip.file(f)!.async('string')))).join('')
    expect(allNotes).toContain('First, click File at the top left.')
  })

  it('shows a note instead of a picture when the screenshot is missing', async () => {
    const zip = await unzip(await buildSlidesPptx(project, images))
    const slide3 = await zip.file('ppt/slides/slide3.xml')!.async('string')
    expect(slide3).toContain('(Screenshot missing)')
    expect(slide3).not.toContain('name="Highlight"')
  })
})
