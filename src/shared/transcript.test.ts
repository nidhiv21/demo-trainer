import { describe, expect, it } from 'vitest'
import { checkTranscript, parseWhisperJsonLines, quoteFilterValue, transcriptCues, whisperFilter } from './transcript'

describe('parseWhisperJsonLines', () => {
  it('reads segments in seconds, skipping non-speech and broken lines', () => {
    const out = [
      '{"start":0,"end":5040,"text":" First, click the search box.","language":"en"}',
      '{"start":5040,"end":7040,"text":"[BLANK_AUDIO]","language":"en"}',
      'not json',
      '{"start":7040,"end":9000,"text":"Type Notepad and open it.","language":"en"}'
    ].join('\n')
    expect(parseWhisperJsonLines(out)).toEqual([
      { start: 0, end: 5.04, text: 'First, click the search box.' },
      { start: 7.04, end: 9, text: 'Type Notepad and open it.' }
    ])
  })
})

describe('checkTranscript', () => {
  it('accepts a good transcript and rejects a broken one', () => {
    const good = { schema_version: 1, model: 'ggml-base.en.bin', audio: 'my_voice.wav', segments: [{ start: 1, end: 2, text: 'Hi' }] }
    expect(checkTranscript(good)?.segments).toHaveLength(1)
    expect(checkTranscript({ segments: [{ start: 2, end: 1, text: 'x' }] })).toBeNull()
    expect(checkTranscript('nope')).toBeNull()
  })
})

describe('transcriptCues', () => {
  it('keeps each segment at its own time, inside the video', () => {
    const cues = transcriptCues(
      [
        { start: 3, end: 5, text: 'Click File.' },
        { start: 9, end: 30, text: 'Then Save.' }
      ],
      12
    )
    expect(cues).toEqual([
      { start: 3, end: 5, text: 'Click File.' },
      { start: 9, end: 12, text: 'Then Save.' }
    ])
  })
})

describe('whisper filter', () => {
  it('quotes the model file name and sends the text to FFmpeg’s output', () => {
    expect(whisperFilter('ggml-base.en.bin')).toBe(
      "whisper=model='ggml-base.en.bin':language=en:use_gpu=false:queue=20:destination='pipe\\:1':format=json"
    )
    expect(quoteFilterValue("it's.bin")).toBe("'it'\\''s.bin'")
  })
})
