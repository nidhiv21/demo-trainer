import { describe, expect, it } from 'vitest'
import { deleteStep, dragBox, fitBoxInFrame, moveStep, projectsDiffer, screenToImage, setStepBox, setStepText } from './editor'
import type { ProjectFile, Step } from './project'

function step(id: string, text = ''): Step {
  return {
    id,
    title: text,
    description: text,
    narration_text: text,
    screenshot: `screenshots/${id}.png`,
    highlight_box: { x: 10, y: 10, w: 160, h: 60 },
    start_time: 0,
    end_time: 1,
    needs_text: text === ''
  }
}

const project: ProjectFile = {
  schema_version: 1,
  title: 'Demo',
  video: 'recording.mp4',
  voice_source: 'ai',
  steps: [step('step-a'), step('step-b'), step('step-c')]
}
const ids = (p: ProjectFile): string[] => p.steps.map((s) => s.id)
const frame = { width: 1920, height: 1080 }

describe('editing text', () => {
  it('changes one field and keeps needs_text right', () => {
    let p = setStepText(project, 'step-b', 'title', 'Open File')
    expect(p.steps[1].title).toBe('Open File')
    expect(p.steps[1].needs_text).toBe(true)
    p = setStepText(p, 'step-b', 'description', 'Click File.')
    p = setStepText(p, 'step-b', 'narration_text', 'Now click File.')
    expect(p.steps[1].needs_text).toBe(false)
    p = setStepText(p, 'step-b', 'title', '   ')
    expect(p.steps[1].needs_text).toBe(true)
  })
  it('does not change the original project', () => {
    setStepText(project, 'step-a', 'title', 'x')
    expect(project.steps[0].title).toBe('')
  })
})

describe('reordering and deleting', () => {
  it('moves steps up, down and by drag', () => {
    expect(ids(moveStep(project, 0, 1))).toEqual(['step-b', 'step-a', 'step-c'])
    expect(ids(moveStep(project, 2, 1))).toEqual(['step-a', 'step-c', 'step-b'])
    expect(ids(moveStep(project, 0, 2))).toEqual(['step-b', 'step-c', 'step-a'])
    expect(ids(moveStep(project, 2, 0))).toEqual(['step-c', 'step-a', 'step-b'])
  })
  it('ignores moves past the ends', () => {
    expect(moveStep(project, 0, -1)).toBe(project)
    expect(ids(moveStep(project, 2, 9))).toEqual(['step-a', 'step-b', 'step-c'])
    expect(moveStep(project, 5, 0)).toBe(project)
  })
  it('deletes a step but never the last one', () => {
    const p = deleteStep(project, 'step-b')
    expect(ids(p)).toEqual(['step-a', 'step-c'])
    const one = deleteStep(deleteStep(p, 'step-a'), 'step-c')
    expect(ids(one)).toEqual(['step-c'])
    expect(deleteStep(project, 'nope')).toBe(project)
  })
  it('keeps ids when reordering', () => {
    expect(new Set(ids(moveStep(project, 0, 2)))).toEqual(new Set(ids(project)))
  })
})

describe('highlight box', () => {
  const box = { x: 100, y: 100, w: 160, h: 60 }

  it('moves the box and keeps it inside the frame', () => {
    expect(dragBox(box, 'move', 50.4, -20.6, frame)).toEqual({ x: 150, y: 79, w: 160, h: 60 })
    expect(dragBox(box, 'move', -500, -500, frame)).toEqual({ x: 0, y: 0, w: 160, h: 60 })
    expect(dragBox(box, 'move', 5000, 5000, frame)).toEqual({ x: 1760, y: 1020, w: 160, h: 60 })
  })

  it('resizes from each side and corner', () => {
    expect(dragBox(box, 'e', 40, 0, frame)).toEqual({ x: 100, y: 100, w: 200, h: 60 })
    expect(dragBox(box, 's', 0, 40, frame)).toEqual({ x: 100, y: 100, w: 160, h: 100 })
    expect(dragBox(box, 'w', -20, 0, frame)).toEqual({ x: 80, y: 100, w: 180, h: 60 })
    expect(dragBox(box, 'n', 0, 10, frame)).toEqual({ x: 100, y: 110, w: 160, h: 50 })
    expect(dragBox(box, 'se', 10, 10, frame)).toEqual({ x: 100, y: 100, w: 170, h: 70 })
    expect(dragBox(box, 'nw', -10, -10, frame)).toEqual({ x: 90, y: 90, w: 170, h: 70 })
  })

  it('never shrinks below the minimum or flips over', () => {
    expect(dragBox(box, 'e', -1000, 0, frame)).toEqual({ x: 100, y: 100, w: 10, h: 60 })
    expect(dragBox(box, 'w', 1000, 0, frame)).toEqual({ x: 250, y: 100, w: 10, h: 60 })
    expect(dragBox(box, 'n', 0, 1000, frame)).toEqual({ x: 100, y: 150, w: 160, h: 10 })
  })

  it('stops resizing at the frame edges', () => {
    expect(dragBox(box, 'nw', -1000, -1000, frame)).toEqual({ x: 0, y: 0, w: 260, h: 160 })
    expect(dragBox(box, 'se', 5000, 5000, frame)).toEqual({ x: 100, y: 100, w: 1820, h: 980 })
  })

  it('pulls a box that is outside the frame back in', () => {
    expect(fitBoxInFrame({ x: 1900, y: -5, w: 160, h: 60 }, frame)).toEqual({ x: 1760, y: 0, w: 160, h: 60 })
    expect(fitBoxInFrame({ x: 0, y: 0, w: 5000, h: 2 }, frame)).toEqual({ x: 0, y: 0, w: 1920, h: 10 })
  })

  it('converts screen distances to image pixels', () => {
    expect(screenToImage(100, 960, 1920)).toBe(200)
    expect(screenToImage(10, 0, 1920)).toBe(0)
  })

  it('saves the box on the right step', () => {
    const p = setStepBox(project, 'step-c', { x: 1, y: 2, w: 30, h: 40 })
    expect(p.steps[2].highlight_box).toEqual({ x: 1, y: 2, w: 30, h: 40 })
    expect(p.steps[0].highlight_box).toEqual(project.steps[0].highlight_box)
  })
})

describe('unsaved changes', () => {
  it('notices any change', () => {
    expect(projectsDiffer(project, structuredClone(project))).toBe(false)
    expect(projectsDiffer(project, setStepText(project, 'step-a', 'title', 'x'))).toBe(true)
  })
})
