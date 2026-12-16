import { describe, expect, it } from 'vitest'
import {
  alignVoiceArgs,
  isDigitalSilence,
  levelToMeter,
  micOpenProblem,
  parseDshowMicrophones,
  parseDshowStartTime,
  parsePeakLevels,
  voiceLeadIn
} from './microphone'

const LIST = `[in#0 @ 000001bdf44d2500] "HP True Vision FHD Camera" (video)
[in#0 @ 000001bdf44d2500]   Alternative name "@device_pnp_\\\\?\\usb#vid_0408"
[in#0 @ 000001bdf44d2500] "Microphone Array (Intel® Smart Sound Technology for Digital Microphones)" (audio)
[in#0 @ 000001bdf44d2500]   Alternative name "@device_cm_{33D9A762}\\wave_{B19AA7F6}"
[in#0 @ 000001bdf44d2500] "Headset (Jabra)" (audio)
Error opening input file dummy.`

describe('microphone list', () => {
  it('finds audio devices only, with their exact names', () => {
    expect(parseDshowMicrophones(LIST).map((m) => m.name)).toEqual([
      'Microphone Array (Intel® Smart Sound Technology for Digital Microphones)',
      'Headset (Jabra)'
    ])
  })
  it('returns an empty list when there are none', () => {
    expect(parseDshowMicrophones('[in#0] "Camera" (video)\nError opening input file dummy.')).toEqual([])
  })
})

describe('lining the voice up with the video', () => {
  it('reads the microphone start time', () => {
    const err = `Input #0, gdigrab, from 'desktop':\n  Duration: N/A, start: 1797405178.736081\nInput #1, dshow, from 'audio=Mic':\n  Duration: N/A, start: 1797405179.714389, bitrate: 1411 kb/s`
    expect(parseDshowStartTime(err)).toBeCloseTo(1797405179.714389)
  })
  it('adds silence when the microphone started later than the screen', () => {
    // The microphone's first sound arrived 0.978 s after the first frame; it was spoken one 50 ms buffer earlier.
    expect(voiceLeadIn(1797405178.736081, 1797405179.714389, 50)).toBeCloseTo(0.928)
  })
  it('cuts the start when the microphone started first', () => {
    expect(voiceLeadIn(100, 99.5, 0)).toBeCloseTo(-0.5)
  })
  it('builds the FFmpeg arguments for both cases', () => {
    const later = alignVoiceArgs('raw.wav', 'my_voice.wav', 0.928, 24.2)
    expect(later.join(' ')).toContain('adelay=delays=928:all=1,apad')
    expect(later.join(' ')).toContain('-t 24.200')
    const earlier = alignVoiceArgs('raw.wav', 'my_voice.wav', -0.5, 24.2)
    expect(earlier.slice(2, 6)).toEqual(['-ss', '0.500', '-i', 'raw.wav'])
    expect(earlier.join(' ')).not.toContain('adelay')
  })
})

describe('level meter', () => {
  it('reads the loudness readings, including total silence', () => {
    const text = 'lavfi.astats.Overall.Peak_level=-84.288134\nframe:1\nlavfi.astats.Overall.Peak_level=-inf\n'
    expect(parsePeakLevels(text)).toEqual([-84.288134, -Infinity])
  })
  it('maps loudness to the meter', () => {
    expect(levelToMeter(0)).toBe(1)
    expect(levelToMeter(-30)).toBe(0.5)
    expect(levelToMeter(-90)).toBe(0)
    expect(levelToMeter(-Infinity)).toBe(0)
  })
  it('spots total silence, which usually means Windows is blocking the microphone', () => {
    expect(isDigitalSilence([-Infinity, -Infinity])).toBe(true)
    expect(isDigitalSilence([-90.3, -84.2])).toBe(false) // a quiet room still has some noise
    expect(isDigitalSilence([])).toBe(false)
  })
  it('explains microphone problems in plain words', () => {
    expect(micOpenProblem('Could not find audio only device with name [x]', 'x')).toContain('was not found')
    expect(micOpenProblem('Access is denied', 'x')).toContain('Privacy & security → Microphone')
  })
})
