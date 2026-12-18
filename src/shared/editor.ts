// Pure logic for the step editor: changing text, reordering, deleting, and
// moving or resizing the highlight box. No Node, Electron or React here.
import { stepNeedsText, type HighlightBox, type ProjectFile, type Step } from './project'

export type TextField = 'title' | 'description' | 'narration_text'

/** Changes one text field of one step, and keeps the "Needs text" flag right. */
export function setStepText(project: ProjectFile, id: string, field: TextField, value: string): ProjectFile {
  return {
    ...project,
    steps: project.steps.map((s) => {
      if (s.id !== id) return s
      const changed: Step = { ...s, [field]: value }
      changed.needs_text = stepNeedsText(changed)
      return changed
    })
  }
}

/** Moves the step at `from` so it ends up at position `to` (both 0-based). */
export function moveStep(project: ProjectFile, from: number, to: number): ProjectFile {
  const n = project.steps.length
  if (from < 0 || from >= n) return project
  const target = Math.min(Math.max(to, 0), n - 1)
  if (target === from) return project
  const steps = [...project.steps]
  const [step] = steps.splice(from, 1)
  steps.splice(target, 0, step)
  return { ...project, steps }
}

/** Removes a step. The last remaining step can't be removed (a project needs one). */
export function deleteStep(project: ProjectFile, id: string): ProjectFile {
  if (project.steps.length <= 1) return project
  const steps = project.steps.filter((s) => s.id !== id)
  return steps.length === project.steps.length ? project : { ...project, steps }
}

/** Shows or hides one step's red box (in the editor and every export). */
export function setStepBoxShown(project: ProjectFile, id: string, shown: boolean): ProjectFile {
  return { ...project, steps: project.steps.map((s) => (s.id === id ? { ...s, show_box: shown } : s)) }
}

export function setStepBox(project: ProjectFile, id: string, box: HighlightBox): ProjectFile {
  return { ...project, steps: project.steps.map((s) => (s.id === id ? { ...s, highlight_box: { ...box } } : s)) }
}

/** Which part of the box is being dragged: the middle, a side, or a corner. */
export type BoxHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

export const MIN_BOX_SIZE = 10

/**
 * The box after dragging `handle` by (dx, dy) image pixels, starting from `start`.
 * The box stays inside the frame and never gets smaller than MIN_BOX_SIZE.
 * Results are whole pixels.
 */
export function dragBox(
  start: HighlightBox,
  handle: BoxHandle,
  dx: number,
  dy: number,
  frame: { width: number; height: number }
): HighlightBox {
  const fw = Math.max(1, frame.width)
  const fh = Math.max(1, frame.height)
  const minW = Math.min(MIN_BOX_SIZE, fw)
  const minH = Math.min(MIN_BOX_SIZE, fh)
  // Start from a box that is already inside the frame.
  const s = fitBoxInFrame(start, frame)

  if (handle === 'move') {
    return {
      x: Math.round(clamp(s.x + dx, 0, fw - s.w)),
      y: Math.round(clamp(s.y + dy, 0, fh - s.h)),
      w: s.w,
      h: s.h
    }
  }

  let left = s.x
  let top = s.y
  let right = s.x + s.w
  let bottom = s.y + s.h
  if (handle.includes('w')) left = clamp(left + dx, 0, right - minW)
  if (handle.includes('e')) right = clamp(right + dx, left + minW, fw)
  if (handle.includes('n')) top = clamp(top + dy, 0, bottom - minH)
  if (handle.includes('s')) bottom = clamp(bottom + dy, top + minH, fh)

  const x = Math.round(left)
  const y = Math.round(top)
  return { x, y, w: Math.round(right) - x, h: Math.round(bottom) - y }
}

/** Pulls a box back inside the frame (shrinking it if it is bigger than the frame). */
export function fitBoxInFrame(box: HighlightBox, frame: { width: number; height: number }): HighlightBox {
  const fw = Math.max(1, frame.width)
  const fh = Math.max(1, frame.height)
  const w = clamp(box.w, Math.min(MIN_BOX_SIZE, fw), fw)
  const h = clamp(box.h, Math.min(MIN_BOX_SIZE, fh), fh)
  return { x: clamp(box.x, 0, fw - w), y: clamp(box.y, 0, fh - h), w, h }
}

/** Turns a distance on screen into image pixels, given how big the image is shown. */
export function screenToImage(distance: number, shownSize: number, imageSize: number): number {
  if (shownSize <= 0) return 0
  return (distance * imageSize) / shownSize
}

/** True when two projects differ (used for the "Unsaved changes" label). */
export function projectsDiffer(a: ProjectFile, b: ProjectFile): boolean {
  return JSON.stringify(a) !== JSON.stringify(b)
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), Math.max(min, max))
}
