import { describe, expect, it } from 'vitest'
import {
  buildClickEvents,
  buttonName,
  clickVideoTime,
  evenCaptureRect,
  formatClock,
  parseFfmpegDuration,
  parseFfmpegStartTime,
  pointInRect,
  projectFolderName,
  screenshotPath,
  screenshotTime,
  uniqueName,
  type RawClick
} from './recording'
import { pathEnvDirs } from './paths'
import { buildStepsRequest } from './stepsRequest'

describe('time maths', () => {
  it('turns wall-clock click time into video seconds', () => {
    expect(clickVideoTime(1797327770141, 1797327767.141384)).toBe(3)
    expect(clickVideoTime(1797327767641, 1797327767.141)).toBe(0.5)
  })

  it('takes the screenshot just before the click, inside the video', () => {
    expect(screenshotTime(3, 10)).toBe(2.9)
    expect(screenshotTime(0.05, 10)).toBe(0)
    expect(screenshotTime(10, 10)).toBe(9.9)
    expect(screenshotTime(12, 10)).toBe(9.95)
    expect(screenshotTime(3, 10, 0.5)).toBe(2.5)
  })

  it('formats a clock', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(65.9)).toBe('1:05')
  })
})

describe('geometry', () => {
  const r = { x: 10, y: 20, width: 100, height: 50 }
  it('checks points in a rectangle (right/bottom edge excluded)', () => {
    expect(pointInRect(10, 20, r)).toBe(true)
    expect(pointInRect(109, 69, r)).toBe(true)
    expect(pointInRect(110, 30, r)).toBe(false)
    expect(pointInRect(9, 30, r)).toBe(false)
  })

  it('makes the capture size even for H.264', () => {
    expect(evenCaptureRect({ x: 0, y: 0, width: 1921, height: 1081 })).toEqual({ x: 0, y: 0, width: 1920, height: 1080 })
    expect(evenCaptureRect({ x: 0, y: 0, width: 1919.6, height: 864 })).toEqual({ x: 0, y: 0, width: 1920, height: 864 })
  })
})

describe('buildClickEvents', () => {
  const start = 1000 // video started at 1000 s since 1970
  const click = (seconds: number, x: number, y: number, extra: Partial<RawClick> = {}): RawClick => ({
    epochMs: (start + seconds) * 1000,
    screenX: x,
    screenY: y,
    button: 'left',
    clickCount: 1,
    ...extra
  })

  it('keeps clicks in order with video time, relative position and screenshot names', () => {
    const events = buildClickEvents([click(1.5, 100, 200), click(4, 300, 400, { button: 'right', clickCount: 2 })], {
      videoStartEpochSeconds: start,
      duration: 10,
      captureRect: { x: 0, y: 0, width: 1920, height: 1080 },
      ignoreRects: []
    })
    expect(events).toEqual([
      { index: 1, time: 1.5, x: 100, y: 200, button: 'left', click_count: 1, screenshot_time: 1.4, screenshot: 'screenshots/click_001.png' },
      { index: 2, time: 4, x: 300, y: 400, button: 'right', click_count: 2, screenshot_time: 3.9, screenshot: 'screenshots/click_002.png' }
    ])
  })

  it('drops clicks on the Stop button, outside the main monitor, and outside the video time', () => {
    const events = buildClickEvents(
      [
        click(-0.5, 100, 100), // before the video
        click(1, 900, 20), // on the Stop toolbar
        click(2, 2500, 300), // on a second monitor
        click(3, 50, 60), // kept
        click(11, 50, 60) // after the video
      ],
      {
        videoStartEpochSeconds: start,
        duration: 10,
        captureRect: { x: 0, y: 0, width: 1920, height: 1080 },
        ignoreRects: [{ x: 840, y: 10, width: 300, height: 80 }]
      }
    )
    expect(events.map((e) => [e.index, e.time, e.screenshot])).toEqual([[1, 3, 'screenshots/click_001.png']])
  })

  it('makes positions relative to the recorded area', () => {
    const [e] = buildClickEvents([click(1, 150, 250)], {
      videoStartEpochSeconds: start,
      duration: 10,
      captureRect: { x: 100, y: 200, width: 800, height: 600 },
      ignoreRects: []
    })
    expect([e.x, e.y]).toEqual([50, 50])
  })
})

describe('names and paths', () => {
  it('names screenshots with relative forward-slash paths', () => {
    expect(screenshotPath(1)).toBe('screenshots/click_001.png')
    expect(screenshotPath(42)).toBe('screenshots/click_042.png')
  })

  it('names project folders by local date and time', () => {
    expect(projectFolderName(new Date(2026, 11, 15, 10, 30, 59))).toBe('2026-12-15_1030_demo')
    expect(projectFolderName(new Date(2026, 0, 5, 9, 7))).toBe('2026-01-05_0907_demo')
  })

  it('finds a free folder name', () => {
    const taken = new Set(['a', 'a_2'])
    expect(uniqueName('a', (n) => taken.has(n))).toBe('a_3')
    expect(uniqueName('b', (n) => taken.has(n))).toBe('b')
  })

  it('splits PATH into folders', () => {
    expect(pathEnvDirs('C:\\a;;"C:\\Program Files\\b" ; c:\\A;C:\\c')).toEqual(['C:\\a', 'C:\\Program Files\\b', 'C:\\c'])
  })

  it('maps uiohook button numbers', () => {
    expect([buttonName(1), buttonName(2), buttonName(3), buttonName(9)]).toEqual(['left', 'right', 'middle', 'other'])
  })
})

describe('FFmpeg output parsing', () => {
  const recordingOutput = `[in#0 @ 000002d32bca3e00] Capturing whole desktop as 1920x1080x32 at (0,0)
Input #0, gdigrab, from 'desktop':
  Duration: N/A, start: 1797327767.141384, bitrate: 663556 kb/s
  Stream #0:0: Video: bmp, bgra, 1920x1080, 663556 kb/s, 30 fps`

  it('reads the wall-clock start of a screen recording', () => {
    expect(parseFfmpegStartTime(recordingOutput)).toBe(1797327767.141384)
    expect(parseFfmpegStartTime('nothing yet')).toBeNull()
  })

  it('reads a file duration', () => {
    expect(parseFfmpegDuration("Input #0, mov,mp4, from 'x.mp4':\n  Duration: 00:01:02.34, start: 0.000000")).toBe(62.34)
    expect(parseFfmpegDuration(recordingOutput)).toBeNull()
  })
})

describe('steps_request.md', () => {
  it('lists every click and uses only relative paths', () => {
    const md = buildStepsRequest({
      schema_version: 1,
      created_at: '2026-12-15T10:30:00.000Z',
      video: 'recording.mp4',
      video_size: { width: 1920, height: 1080 },
      duration: 12.5,
      screenshot_offset: 0.1,
      clicks: [
        { index: 1, time: 1.2, x: 10, y: 20, button: 'left', click_count: 1, screenshot_time: 1.1, screenshot: 'screenshots/click_001.png' },
        { index: 2, time: 2.3, x: 30, y: 40, button: 'left', click_count: 2, screenshot_time: 2.2, screenshot: 'screenshots/click_002.png' }
      ]
    })
    expect(md).toContain('| 1 | 1.20 | 10, 20 | left | screenshots/click_001.png |')
    expect(md).toContain('| 2 | 2.30 | 30, 40 | left (x2) | screenshots/click_002.png |')
    expect(md).toContain('"video": "recording.mp4"')
    expect(md).not.toMatch(/[A-Z]:\\[A-Za-z]/)
  })
})
