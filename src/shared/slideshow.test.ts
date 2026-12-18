import { describe, expect, it } from 'vitest'
import { zipFileName } from './exportLayout'
import { setStepBox, setStepBoxShown } from './editor'
import type { ProjectFile } from './project'
import {
  buildMyVoiceTimeline,
  buildSlideshowFilter,
  buildSlideshowTimeline,
  buildTimeline,
  SILENT_SLIDE_SECONDS,
  SLIDE_LEAD,
  SLIDESHOW_SIZE,
  VOICE_BREATH,
  type TimelineStep
} from './videoTimeline'

describe('slideshow video (imported guides)', () => {
  const steps = [
    { id: 'b', narration_text: 'Second, said first.' },
    { id: 'a', narration_text: '' },
    { id: 'c', narration_text: 'Last one.' }
  ]
  const voices = new Map([
    ['b', 2],
    ['c', 1.5]
  ])

  it('shows each picture in the editor order, with its voice after a short lead', () => {
    const t = buildSlideshowTimeline(steps, voices)
    const first = SLIDE_LEAD + 2 + VOICE_BREATH
    expect(t.slides).toEqual([
      { stepId: 'b', at: 0, duration: first },
      { stepId: 'a', at: first, duration: SILENT_SLIDE_SECONDS },
      { stepId: 'c', at: first + SILENT_SLIDE_SECONDS, duration: SLIDE_LEAD + 1.5 + VOICE_BREATH }
    ])
    expect(t.voices).toEqual([
      { stepId: 'b', at: SLIDE_LEAD, duration: 2 },
      { stepId: 'c', at: first + SILENT_SLIDE_SECONDS + SLIDE_LEAD, duration: 1.5 }
    ])
    expect(t.cues[0]).toEqual({ start: SLIDE_LEAD, end: SLIDE_LEAD + 2, text: 'Second, said first.' })
    expect(t.duration).toBeCloseTo(first + SILENT_SLIDE_SECONDS + SLIDE_LEAD + 1.5 + VOICE_BREATH, 3)
  })

  it('builds a filter with one input per slide, then silence, then the voices', () => {
    const t = buildSlideshowTimeline(steps, voices)
    const filter = buildSlideshowFilter(t, SLIDESHOW_SIZE, true)
    expect(filter).toContain('[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080')
    expect(filter).toContain('[s0][s1][s2]concat=n=3:v=1:a=0,subtitles=filename=training.srt')
    expect(filter).toContain('[3:a]atrim=end=')
    expect(filter).toContain('[4:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=delays=500:all=1[a0]')
    expect(filter).toContain('[sil][a0][a1]amix=inputs=3')
    expect(buildSlideshowFilter(t, SLIDESHOW_SIZE, false)).not.toContain('subtitles')
  })
})

describe('hidden red boxes', () => {
  const step = (id: string, start: number, show_box?: boolean): TimelineStep => ({
    id,
    start_time: start,
    end_time: start + 2,
    highlight_box: { x: 1, y: 1, w: 10, h: 10 },
    narration_text: '',
    ...(show_box === undefined ? {} : { show_box })
  })

  it('are left out of recorded videos too', () => {
    const steps = [step('shown', 1), step('hidden', 4, false), step('ticked', 7, true)]
    expect(buildTimeline(steps, new Map(), 10).boxes.map((b) => b.stepId)).toEqual(['shown', 'ticked'])
    expect(buildMyVoiceTimeline(steps, 10, []).boxes.map((b) => b.stepId)).toEqual(['shown', 'ticked'])
  })

  it('can be shown again in the editor, and moving a box keeps the choice', () => {
    const project: ProjectFile = {
      schema_version: 1,
      title: '',
      video: '',
      voice_source: 'ai',
      source: 'import',
      steps: [{ id: 'x', title: '', description: '', screenshot: 's.png', highlight_box: { x: 0, y: 0, w: 1, h: 1 }, narration_text: '', start_time: 0, end_time: 1, needs_text: true, show_box: false }]
    }
    const moved = setStepBox(project, 'x', { x: 5, y: 5, w: 20, h: 20 })
    expect(moved.steps[0].show_box).toBe(false)
    expect(setStepBoxShown(moved, 'x', true).steps[0]).toMatchObject({ show_box: true, highlight_box: { x: 5, y: 5, w: 20, h: 20 } })
  })
})

describe('Save as zip', () => {
  it('suggests a safe file name from the demo title', () => {
    expect(zipFileName('How to save: a file?')).toBe('How to save a file - training.zip')
    expect(zipFileName('  ')).toBe('Training - training.zip')
    expect(zipFileName('Ends with dots...')).toBe('Ends with dots - training.zip')
  })
})
