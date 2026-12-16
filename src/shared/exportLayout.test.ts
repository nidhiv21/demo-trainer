import { describe, expect, it } from 'vitest'
import {
  boxOnPlacedImage,
  drawBoxOnPixels,
  exportDocumentTitle,
  exportStepHeading,
  fitImageInArea,
  fitPixels,
  highlightThickness,
  stepCountText
} from './exportLayout'

describe('fitImageInArea', () => {
  it('fits a wide image to the area width and centres it vertically', () => {
    const r = fitImageInArea({ width: 1920, height: 1080 }, { x: 0.5, y: 1, w: 12, h: 6 })
    expect(r.w).toBeCloseTo(10.6667, 3)
    expect(r.h).toBeCloseTo(6, 5)
    expect(r.x).toBeCloseTo(0.5 + (12 - 10.6667) / 2, 3)
    expect(r.y).toBeCloseTo(1, 5)
  })
  it('fits a tall image to the area height', () => {
    const r = fitImageInArea({ width: 500, height: 1000 }, { x: 0, y: 0, w: 10, h: 4 })
    expect(r.h).toBeCloseTo(4)
    expect(r.w).toBeCloseTo(2)
    expect(r.x).toBeCloseTo(4)
  })
})

describe('boxOnPlacedImage', () => {
  it('scales the box with the picture', () => {
    const placed = { x: 1, y: 2, w: 9.6, h: 5.4 } // 1920x1080 shown at 0.005 in/px
    const r = boxOnPlacedImage({ x: 100, y: 200, w: 160, h: 60 }, { width: 1920, height: 1080 }, placed)
    expect(r.x).toBeCloseTo(1.5)
    expect(r.y).toBeCloseTo(3)
    expect(r.w).toBeCloseTo(0.8)
    expect(r.h).toBeCloseTo(0.3)
  })
  it('keeps a box that sticks out inside the picture', () => {
    const r = boxOnPlacedImage({ x: 1850, y: -10, w: 160, h: 60 }, { width: 1920, height: 1080 }, { x: 0, y: 0, w: 1920, h: 1080 })
    expect(r).toEqual({ x: 1850, y: 0, w: 70, h: 50 })
  })
})

describe('fitPixels', () => {
  it('shrinks to the max width and keeps the shape', () => {
    expect(fitPixels({ width: 1920, height: 1080 }, 600, 500)).toEqual({ width: 600, height: 338 })
  })
  it('shrinks to the max height when that is tighter', () => {
    expect(fitPixels({ width: 1000, height: 1000 }, 600, 400)).toEqual({ width: 400, height: 400 })
  })
  it('never enlarges a small image', () => {
    expect(fitPixels({ width: 300, height: 200 }, 600, 500)).toEqual({ width: 300, height: 200 })
  })
})

describe('highlightThickness', () => {
  it('is at least 3 and grows with the screen', () => {
    expect(highlightThickness({ width: 800, height: 600 })).toBe(3)
    expect(highlightThickness({ width: 1920, height: 1080 })).toBe(4)
    expect(highlightThickness({ width: 3840, height: 2160 })).toBe(8)
  })
})

describe('drawBoxOnPixels', () => {
  const size = { width: 10, height: 8 }
  const at = (px: Uint8Array, x: number, y: number): number[] => Array.from(px.slice((y * 10 + x) * 4, (y * 10 + x) * 4 + 4))

  it('draws a red outline inside the box and leaves the middle alone (RGBA)', () => {
    const px = new Uint8Array(10 * 8 * 4)
    drawBoxOnPixels(px, size, { x: 2, y: 1, w: 6, h: 5 }, 1, { r: 255, g: 0, b: 0 }, 'rgba')
    expect(at(px, 2, 1)).toEqual([255, 0, 0, 255]) // top-left corner
    expect(at(px, 7, 5)).toEqual([255, 0, 0, 255]) // bottom-right corner (inside)
    expect(at(px, 4, 3)).toEqual([0, 0, 0, 0]) // middle untouched
    expect(at(px, 8, 1)).toEqual([0, 0, 0, 0]) // just outside the right edge
    expect(at(px, 2, 6)).toEqual([0, 0, 0, 0]) // just below the box
  })
  it('swaps red and blue for BGRA bitmaps', () => {
    const px = new Uint8Array(10 * 8 * 4)
    drawBoxOnPixels(px, size, { x: 0, y: 0, w: 3, h: 3 }, 1, { r: 255, g: 10, b: 20 }, 'bgra')
    expect(at(px, 0, 0)).toEqual([20, 10, 255, 255])
  })
  it('clips a box that sticks out of the picture without crashing', () => {
    const px = new Uint8Array(10 * 8 * 4)
    drawBoxOnPixels(px, size, { x: 7, y: 6, w: 50, h: 50 }, 2, { r: 255, g: 0, b: 0 }, 'rgba')
    expect(at(px, 9, 7)).toEqual([255, 0, 0, 255])
    expect(at(px, 6, 5)).toEqual([0, 0, 0, 0])
  })
  it('does nothing for a box fully outside the picture', () => {
    const px = new Uint8Array(10 * 8 * 4)
    drawBoxOnPixels(px, size, { x: 20, y: 20, w: 5, h: 5 }, 2, { r: 255, g: 0, b: 0 }, 'rgba')
    expect(px.every((v) => v === 0)).toBe(true)
  })
})

describe('text helpers', () => {
  it('builds step headings with and without a title', () => {
    expect(exportStepHeading({ title: '  Open the File menu ' }, 0)).toBe('Step 1: Open the File menu')
    expect(exportStepHeading({ title: '' }, 4)).toBe('Step 5')
  })
  it('falls back for an empty document title', () => {
    expect(exportDocumentTitle('  ')).toBe('Step-by-step guide')
    expect(exportDocumentTitle('Save in Notepad')).toBe('Save in Notepad')
  })
  it('counts steps in plain words', () => {
    expect(stepCountText(1)).toBe('1 step')
    expect(stepCountText(3)).toBe('3 steps')
  })
})
