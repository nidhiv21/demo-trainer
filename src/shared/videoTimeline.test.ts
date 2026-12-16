import { describe, expect, it } from 'vitest'
import {
  buildSrt,
  buildTimeline,
  buildVideoFilter,
  captionCues,
  filterScriptArgs,
  formatSrtTime,
  parseProgressSeconds,
  parseVideoSize,
  splitCaption,
  VOICE_BREATH,
  BOX_AFTER_CLICK,
  BOX_BEFORE_CLICK_MY_VOICE,
  buildMyVoiceTimeline,
  MY_VOICE_ID,
  stepTextCues,
  type TimelineStep
} from './videoTimeline'

const box = { x: 100, y: 200, w: 160, h: 60 }
const step = (id: string, start: number, end: number, narration = 'Click here.'): TimelineStep => ({
  id,
  start_time: start,
  end_time: end,
  highlight_box: box,
  narration_text: narration
})

describe('buildTimeline', () => {
  it('freezes on the frame before each click for the whole voice, then plays the click', () => {
    // Step a: click at 2 s, voice 1 s. Step b: click at 6 s, voice 2 s. Recording is 12 s.
    const t = buildTimeline([step('a', 2, 6), step('b', 6, 10)], new Map([['a', 1], ['b', 2]]), 12)
    expect(t.pieces.map((p) => [p.srcStart, p.srcEnd, p.freeze, p.stepId])).toEqual([
      [0, 1.9, 0, null], // before the first step: plays normally
      [1.9, 5.9, 1 + VOICE_BREATH, 'a'], // frozen 0.1 s before the click, then the click plays
      [5.9, 10, 2 + VOICE_BREATH, 'b'],
      [10, 12, 0, null]
    ])
    expect(t.duration).toBeCloseTo(12 + 1 + 2 + 2 * VOICE_BREATH)
  })

  it('starts each voice and subtitle with the freeze and ends them before the click plays', () => {
    const t = buildTimeline([step('a', 2, 6, 'Click File.'), step('b', 6, 10, 'Click Save.')], new Map([['a', 1], ['b', 2]]), 12)
    for (const v of t.voices) {
      const piece = t.pieces.find((p) => p.stepId === v.stepId)!
      // The voice starts exactly when the frozen frame appears...
      expect(v.at).toBe(piece.outStart)
      // ...and has finished before the frozen frame ends and the click plays.
      expect(v.at + v.duration).toBeLessThanOrEqual(piece.outStart + piece.freeze)
    }
    expect(t.cues).toEqual([
      { start: 1.9, end: 2.9, text: 'Click File.' },
      { start: 1.9 + 1 + VOICE_BREATH + 4, end: 1.9 + 1 + VOICE_BREATH + 4 + 2, text: 'Click Save.' }
    ])
  })

  it('turns the box off half a second after the click', () => {
    // Click at 2 s, so the piece starts at 1.9 s; voice 1 s.
    const t = buildTimeline([step('a', 2, 6)], new Map([['a', 1]]), 6)
    const a = t.boxes.find((b) => b.stepId === 'a')!
    // On from the start of the freeze (1.9 s); off after the freeze (1 + breath), 0.1 s to the click, then 0.5 s more.
    expect(a.from).toBeCloseTo(1.9)
    expect(a.to).toBeCloseTo(1.9 + 1 + VOICE_BREATH + 0.1 + BOX_AFTER_CLICK)
    expect(buildVideoFilter(t, { width: 1920, height: 1080 }, false)).toContain(
      `enable='gte(t,${a.from.toFixed(3)})*lt(t,${a.to.toFixed(3)})'`
    )
  })

  it('never keeps the box past the end of a short step', () => {
    const t = buildTimeline([step('a', 2, 2.2), step('b', 2.2, 6)], new Map(), 6)
    const piece = t.pieces.find((p) => p.stepId === 'a')!
    const show = t.boxes.find((b) => b.stepId === 'a')!
    expect(show.to - show.from).toBeCloseTo(piece.srcEnd - piece.srcStart)
  })

  it('plays a step without a voice straight through, with its box', () => {
    const t = buildTimeline([step('a', 2, 6, '')], new Map(), 6)
    const a = t.pieces.find((p) => p.stepId === 'a')!
    expect(a.freeze).toBe(0)
    expect(t.boxes.find((b) => b.stepId === 'a')!.box).toEqual(box)
    expect(t.duration).toBe(6)
  })

  it('follows recording order, not editor order', () => {
    const t = buildTimeline([step('late', 6, 8), step('early', 1, 6)], new Map(), 8)
    expect(t.pieces.filter((p) => p.stepId).map((p) => p.stepId)).toEqual(['early', 'late'])
  })

  it('keeps overlapping and out-of-range times inside the recording', () => {
    const t = buildTimeline([step('a', 1, 5), step('b', 3, 20)], new Map(), 10)
    expect(t.pieces.map((p) => [p.srcStart, p.srcEnd])).toEqual([
      [0, 0.9],
      [0.9, 2.9], // step a stops where step b's piece begins
      [2.9, 10]
    ])
    expect(t.duration).toBe(10)
  })

  it('gives a zero-length step a frame to freeze on', () => {
    const t = buildTimeline([step('a', 4, 4)], new Map([['a', 2]]), 4)
    const a = t.pieces.find((p) => p.stepId === 'a')!
    expect(a.srcEnd - a.srcStart).toBeCloseTo(0.1)
    expect(a.freeze).toBeGreaterThan(0)
  })

  it('makes subtitles only for steps that have a voice', () => {
    const t = buildTimeline([step('a', 0, 3, 'Click File.'), step('b', 3, 6, '')], new Map([['a', 1.5]]), 6)
    expect(t.cues).toEqual([{ start: 0, end: 1.5, text: 'Click File.' }])
  })
})

describe('buildMyVoiceTimeline', () => {
  it('plays the recording and your voice straight through, with no freezes', () => {
    const t = buildMyVoiceTimeline([step('a', 2, 6), step('b', 6, 10)], 12, [])
    expect(t.pieces).toEqual([{ srcStart: 0, srcEnd: 12, freeze: 0, stepId: null, outStart: 0 }])
    expect(t.voices).toEqual([{ stepId: MY_VOICE_ID, at: 0, duration: 12 }])
    expect(t.duration).toBe(12)
  })

  it('shows each box from shortly before its click until half a second after', () => {
    const t = buildMyVoiceTimeline([step('a', 2, 6), step('b', 6, 10)], 12, [])
    expect(t.boxes.map((b) => [b.stepId, b.from, b.to])).toEqual([
      ['a', 2 - BOX_BEFORE_CLICK_MY_VOICE, 2 + BOX_AFTER_CLICK],
      ['b', 6 - BOX_BEFORE_CLICK_MY_VOICE, 6 + BOX_AFTER_CLICK]
    ])
  })

  it('never shows two boxes at once when clicks are close together', () => {
    const t = buildMyVoiceTimeline([step('a', 2, 2.8), step('b', 2.8, 10)], 12, [])
    expect(t.boxes[1].from).toBeCloseTo(t.boxes[0].to)
  })

  it('makes subtitles from the step text, from each click to the next step', () => {
    expect(stepTextCues([step('a', 2, 6, 'Click File.'), step('b', 6, 10, '')], 12)).toEqual([{ start: 2, end: 6, text: 'Click File.' }])
  })
})

describe('subtitles', () => {
  it('splits long narration into two-line chunks', () => {
    const chunks = splitCaption('First, click the Search box on the taskbar at the bottom of your screen. Type Notepad and open it.')
    expect(chunks.length).toBeGreaterThan(1)
    for (const c of chunks) {
      expect(c.split('\n').length).toBeLessThanOrEqual(2)
      for (const line of c.split('\n')) expect(line.length).toBeLessThanOrEqual(42)
    }
    expect(chunks.join(' ').replace(/\n/g, ' ')).toBe(
      'First, click the Search box on the taskbar at the bottom of your screen. Type Notepad and open it.'
    )
  })

  it('spreads chunks over the whole voice', () => {
    const cues = captionCues('One two three. Four five six seven eight nine ten eleven twelve.', 10, 4)
    expect(cues[0].start).toBe(10)
    expect(cues[cues.length - 1].end).toBe(14)
  })

  it('writes SRT times and numbering', () => {
    expect(formatSrtTime(3725.5)).toBe('01:02:05,500')
    expect(buildSrt([{ start: 1, end: 2.25, text: 'Hello' }])).toBe('1\n00:00:01,000 --> 00:00:02,250\nHello\n')
  })
})

describe('FFmpeg helpers', () => {
  it('builds a filter with one cut per piece and one input per voice', () => {
    const t = buildTimeline([step('a', 2, 3), step('b', 3, 5)], new Map([['a', 4], ['b', 1]]), 5)
    const filter = buildVideoFilter(t, { width: 1920, height: 1080 }, true)
    expect(filter).toContain(`[0:v]split=${t.pieces.length}`)
    expect(filter).toContain('tpad=start_mode=clone')
    expect(filter).toContain('drawbox=x=100:y=200:w=160:h=60')
    expect(filter).toContain('subtitles=filename=training.srt')
    expect(filter).toContain('[2:a]')
    expect(filter).toContain('[3:a]')
    expect(filter).toContain('amix=inputs=3')
  })

  it('leaves subtitles out when asked', () => {
    const t = buildTimeline([step('a', 0, 2)], new Map(), 2)
    expect(buildVideoFilter(t, { width: 1280, height: 720 }, false)).not.toContain('subtitles')
  })

  it('picks the filter-file option for the FFmpeg version', () => {
    expect(filterScriptArgs('9.1-full_build-www.gyan.dev', 'f.txt')).toEqual(['-/filter_complex', 'f.txt'])
    expect(filterScriptArgs('6.1.1', 'f.txt')).toEqual(['-filter_complex_script', 'f.txt'])
    expect(filterScriptArgs('N-118000-g1234', 'f.txt')).toEqual(['-/filter_complex', 'f.txt'])
  })

  it('reads the video size and progress', () => {
    const probe = '  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(progressive), 1920x1080, 2315 kb/s, 30 fps'
    expect(parseVideoSize(probe)).toEqual({ width: 1920, height: 1080 })
    expect(parseVideoSize('no video here')).toBeNull()
    expect(parseProgressSeconds('out_time_us=1500000')).toBe(1.5)
    expect(parseProgressSeconds('frame=10')).toBeNull()
  })
})
