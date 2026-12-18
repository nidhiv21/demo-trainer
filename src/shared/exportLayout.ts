// Pure maths for the Word and PowerPoint exports: fitting screenshots on a page
// or slide, placing the highlight box, and drawing the box onto a screenshot.
// No Node, Electron or library imports here, so it is easy to unit test.
import type { HighlightBox, Step } from './project'

export interface Area {
  x: number
  y: number
  w: number
  h: number
}

export interface Size {
  width: number
  height: number
}

/** The biggest rectangle with the image's shape that fits in `area`, centred in it. */
export function fitImageInArea(image: Size, area: Area): Area {
  const iw = Math.max(1, image.width)
  const ih = Math.max(1, image.height)
  const scale = Math.min(area.w / iw, area.h / ih)
  const w = iw * scale
  const h = ih * scale
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h }
}

/**
 * Where the highlight box goes once the image is shown at `placed`.
 * `box` is in the image's own pixels. The result stays inside the picture.
 */
export function boxOnPlacedImage(box: HighlightBox, image: Size, placed: Area): Area {
  const iw = Math.max(1, image.width)
  const ih = Math.max(1, image.height)
  const left = clamp(box.x, 0, iw)
  const top = clamp(box.y, 0, ih)
  const right = clamp(box.x + box.w, left, iw)
  const bottom = clamp(box.y + box.h, top, ih)
  const sx = placed.w / iw
  const sy = placed.h / ih
  return { x: placed.x + left * sx, y: placed.y + top * sy, w: (right - left) * sx, h: (bottom - top) * sy }
}

/** Whole-pixel display size for an image that must fit inside maxWidth × maxHeight (never enlarged). */
export function fitPixels(image: Size, maxWidth: number, maxHeight: number): Size {
  const iw = Math.max(1, image.width)
  const ih = Math.max(1, image.height)
  const scale = Math.min(1, maxWidth / iw, maxHeight / ih)
  return { width: Math.max(1, Math.round(iw * scale)), height: Math.max(1, Math.round(ih * scale)) }
}

/** Line thickness for the highlight drawn on a screenshot: thicker on bigger screens. */
export function highlightThickness(image: Size): number {
  return Math.max(3, Math.round(Math.max(image.width, image.height) / 480))
}

/**
 * Draws the outline of `box` onto raw pixels, in place.
 * `pixels` has 4 bytes per pixel, rows top to bottom. `order` says where red and blue are
 * (Electron's bitmaps on Windows are 'bgra'). The line is drawn just inside the box edge.
 */
export function drawBoxOnPixels(
  pixels: Uint8Array,
  size: Size,
  box: HighlightBox,
  thickness: number,
  color: { r: number; g: number; b: number },
  order: 'rgba' | 'bgra'
): void {
  const { width, height } = size
  if (width <= 0 || height <= 0 || pixels.length < width * height * 4) return
  const left = Math.round(clamp(box.x, 0, width))
  const top = Math.round(clamp(box.y, 0, height))
  const right = Math.round(clamp(box.x + box.w, 0, width)) // exclusive
  const bottom = Math.round(clamp(box.y + box.h, 0, height)) // exclusive
  if (right <= left || bottom <= top) return
  const t = Math.max(1, Math.round(thickness))
  const [c0, c2] = order === 'rgba' ? [color.r, color.b] : [color.b, color.r]

  const paint = (x0: number, y0: number, x1: number, y1: number): void => {
    for (let y = Math.max(y0, top); y < Math.min(y1, bottom); y++) {
      for (let x = Math.max(x0, left); x < Math.min(x1, right); x++) {
        const i = (y * width + x) * 4
        pixels[i] = c0
        pixels[i + 1] = color.g
        pixels[i + 2] = c2
        pixels[i + 3] = 255
      }
    }
  }
  paint(left, top, right, top + t) // top edge
  paint(left, bottom - t, right, bottom) // bottom edge
  paint(left, top, left + t, bottom) // left edge
  paint(right - t, top, right, bottom) // right edge
}

/** "Step 3: Open the File menu", or just "Step 3" when the title is still empty. */
export function exportStepHeading(step: Pick<Step, 'title'>, index: number): string {
  const title = step.title.trim()
  return title ? `Step ${index + 1}: ${title}` : `Step ${index + 1}`
}

/** The demo title for the cover, with a fallback when it is empty. */
export function exportDocumentTitle(title: string): string {
  return title.trim() || 'Step-by-step guide'
}

/** Short line under the title: "5 steps". */
export function stepCountText(count: number): string {
  return `${count} ${count === 1 ? 'step' : 'steps'}`
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), Math.max(min, max))
}

/** The suggested name for "Save as zip": the demo title made safe for Windows, e.g. "How to save a file - training.zip". */
export function zipFileName(title: string): string {
  const safe = title
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 80)
    .trim()
  return `${safe || 'Training'} - training.zip`
}
