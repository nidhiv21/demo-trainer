// Video export: rebuilds exports/training.mp4 and exports/training.srt from the
// saved project.json, the recording and each step's Windows voice.
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Size } from '@shared/exportLayout'
import { MY_VOICE_FILE } from '@shared/microphone'
import { isImported, parseJsonText, type ProjectFile } from '@shared/project'
import { checkTranscript, TRANSCRIPT_FILE, transcriptCues } from '@shared/transcript'
import { parseFfmpegDuration } from '@shared/recording'
import {
  buildMyVoiceTimeline,
  buildSlideshowFilter,
  buildSlideshowTimeline,
  buildSrt,
  buildTimeline,
  buildVideoFilter,
  filterScriptArgs,
  parseProgressSeconds,
  parseVideoSize,
  SLIDESHOW_SIZE,
  SRT_FILE,
  stepTextCues,
  type Cue,
  type Timeline
} from '@shared/videoTimeline'
import type { StepImages } from './exportDocs'
import { findFfmpeg } from './ffmpeg'
import { log } from './log'
import { transcribe } from './speech'
import { ensureVoices } from './voice'

export const VIDEO_FILE = 'training.mp4'
const FILTER_FILE = 'training.filter.txt'
const TEMP_VIDEO = 'training.tmp.mp4'

export type VideoProgress = (stage: 'voices' | 'video', fraction: number) => void

export type VideoExportResult = { ok: true; warnings: string[] } | { ok: false; message: string }

/** Asks FFmpeg for the recording's length and picture size. */
function probe(ffmpeg: string, video: string): Promise<{ duration: number; size: Size } | null> {
  return new Promise((resolve) => {
    // FFmpeg with only an input prints the description and "exits with an error"; that is expected.
    execFile(ffmpeg, ['-hide_banner', '-i', video], { windowsHide: true, timeout: 30000 }, (_err, _stdout, stderr) => {
      const duration = parseFfmpegDuration(stderr)
      const size = parseVideoSize(stderr)
      if (duration === null || size === null) {
        log('Video export: could not read the recording', stderr)
        resolve(null)
      } else resolve({ duration, size })
    })
  })
}

function runFfmpeg(ffmpeg: string, args: string[], cwd: string, total: number, onProgress: (f: number) => void): Promise<{ ok: boolean; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(ffmpeg, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    let pending = ''
    child.stdout.on('data', (chunk: Buffer) => {
      pending += chunk.toString()
      const lines = pending.split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) {
        const seconds = parseProgressSeconds(line)
        if (seconds !== null && total > 0) onProgress(Math.min(1, seconds / total))
      }
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-20000) // keep the end, where the error is
    })
    child.on('error', (err) => resolve({ ok: false, stderr: `${stderr}\n${err.message}` }))
    child.on('close', (code) => resolve({ ok: code === 0, stderr }))
  })
}

function plainWriteError(err: unknown, name: string): string {
  const code = (err as NodeJS.ErrnoException).code
  if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
    return `${name} could not be replaced because it is open in a video player (or another program). Close it, then click Export again.`
  }
  if (code === 'ENOSPC') return `${name} could not be saved because the disk is full. Free up some space, then click Export again.`
  return `${name} could not be saved. Check that the project folder still exists and isn't read-only, then click Export again.`
}

type Plan = { ok: true; timeline: Timeline; voiceFiles: string[] } | { ok: false; message: string }

/** "Use AI voice (Windows)": one Windows voice per step, frozen on the frame before each click while it plays. */
async function planWithWindowsVoice(
  folder: string,
  project: ProjectFile,
  duration: number,
  warnings: string[],
  onProgress: VideoProgress
): Promise<Plan> {
  // A voice for every step that has voice text (only new or changed ones are made).
  onProgress('voices', 0)
  const voiced = await ensureVoices(folder, project.steps)
  if (!voiced.ok) return { ok: false, message: voiced.message }
  const durations = new Map([...voiced.voices].map(([id, v]) => [id, v.duration]))
  const timeline = buildTimeline(project.steps, durations, duration)
  const silent = project.steps.filter((s) => !durations.has(s.id)).length
  if (silent > 0) {
    warnings.push(`${silent} ${silent === 1 ? 'step has' : 'steps have'} no voice text, so the video is silent there and has no subtitles for ${silent === 1 ? 'it' : 'them'}.`)
  }
  const voiceFiles = timeline.voices.map((v) => join(folder, ...voiced.voices.get(v.stepId)!.file.split('/')))
  return { ok: true, timeline, voiceFiles }
}

/**
 * "Use my recorded voice": the recording and my_voice.wav play straight through together.
 * Subtitles come from what you said (transcript.json, made now if it's missing and
 * speech-to-text is set up), or else from each step's voice text.
 */
async function planWithMyVoice(folder: string, project: ProjectFile, duration: number, warnings: string[], onProgress: VideoProgress): Promise<Plan> {
  const voicePath = join(folder, MY_VOICE_FILE)
  if (!existsSync(voicePath)) {
    return {
      ok: false,
      message:
        'This project is set to use your recorded voice, but my_voice.wav is missing from the project folder. Choose "Use AI voice (Windows)" at the top of the steps, Save, and export again. Or copy the whole project folder again.'
    }
  }
  onProgress('voices', 0)
  const transcriptPath = join(folder, TRANSCRIPT_FILE)
  if (!existsSync(transcriptPath)) {
    const made = await transcribe(folder, MY_VOICE_FILE)
    if (!made.ok) log(`Video export: no transcript (${made.message})`)
  }
  let cues: Cue[] | null = null
  if (existsSync(transcriptPath)) {
    try {
      const parsed = parseJsonText(readFileSync(transcriptPath, 'utf8'))
      const transcript = parsed.ok ? checkTranscript(parsed.value) : null
      if (transcript) cues = transcriptCues(transcript.segments, duration)
      else log(`Video export: ${transcriptPath} could not be used`)
    } catch (err) {
      log(`Video export: could not read ${transcriptPath}`, err)
    }
  }
  if (cues === null) {
    cues = stepTextCues(project.steps, duration)
    warnings.push("The subtitles were made from each step's voice text, because your voice couldn't be turned into text on this PC.")
  }
  onProgress('voices', 1)
  return { ok: true, timeline: buildMyVoiceTimeline(project.steps, duration, cues), voiceFiles: [voicePath] }
}

export async function exportVideo(
  folder: string,
  outDir: string,
  project: ProjectFile,
  images: StepImages,
  onProgress: VideoProgress
): Promise<VideoExportResult> {
  const ffmpeg = await findFfmpeg()
  if (!ffmpeg.ok) return { ok: false, message: ffmpeg.message }
  if (isImported(project)) return exportSlideshow(ffmpeg.path, ffmpeg.version, folder, outDir, project, images, onProgress)

  const video = join(folder, ...project.video.split('/'))
  if (!existsSync(video)) {
    return { ok: false, message: `The recording (${project.video}) is missing from the project folder, so the video can't be made. Check that the whole project folder was copied or unzipped.` }
  }
  const info = await probe(ffmpeg.path, video)
  if (!info) {
    return { ok: false, message: `The recording (${project.video}) could not be read. It may be damaged. Record the demo again, or copy the project folder again.` }
  }

  // 1 and 2. The voice and the plan for the new video.
  const warnings: string[] = []
  const planned =
    project.voice_source === 'mine'
      ? await planWithMyVoice(folder, project, info.duration, warnings, onProgress)
      : await planWithWindowsVoice(folder, project, info.duration, warnings, onProgress)
  if (!planned.ok) return planned
  const { timeline, voiceFiles } = planned
  if (timeline.pieces.length === 0 || timeline.duration <= 0) {
    return { ok: false, message: 'The recording is too short to make a video from. Record the demo again.' }
  }

  const srtPath = join(outDir, SRT_FILE)
  try {
    writeFileSync(`${srtPath}.tmp`, buildSrt(timeline.cues), 'utf8')
    renameSync(`${srtPath}.tmp`, srtPath)
  } catch (err) {
    log(`Video export: could not write ${srtPath}`, err)
    rmSync(`${srtPath}.tmp`, { force: true })
    return { ok: false, message: plainWriteError(err, SRT_FILE) }
  }

  // 3. FFmpeg cuts, freezes, draws the boxes, burns in the subtitles and mixes the voices.
  // It runs inside the exports folder so the subtitle file is found by its plain name
  // (no Windows path escaping needed in the filter).
  const filterPath = join(outDir, FILTER_FILE)
  const tempVideo = join(outDir, TEMP_VIDEO)
  writeFileSync(filterPath, buildVideoFilter(timeline, info.size, timeline.cues.length > 0), 'utf8')
  const args = [
    '-hide_banner',
    '-y',
    '-nostdin',
    '-i',
    video,
    '-f',
    'lavfi',
    '-i',
    'anullsrc=r=48000:cl=stereo',
    ...voiceFiles.flatMap((f) => ['-i', f]),
    ...filterScriptArgs(ffmpeg.version, FILTER_FILE),
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '22',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-movflags',
    '+faststart',
    '-t',
    timeline.duration.toFixed(3),
    '-progress',
    'pipe:1',
    '-nostats',
    tempVideo
  ]
  onProgress('video', 0)
  log(`Video export: ${timeline.pieces.length} pieces, ${timeline.voices.length} voices, ${timeline.duration}s`)
  const result = await runFfmpeg(ffmpeg.path, args, outDir, timeline.duration, (f) => onProgress('video', f))
  rmSync(filterPath, { force: true })
  return finishVideo(result, args, tempVideo, outDir, onProgress, warnings)
}

/** After FFmpeg: swap the new video in, or explain what went wrong. */
function finishVideo(
  result: { ok: boolean; stderr: string },
  args: string[],
  tempVideo: string,
  outDir: string,
  onProgress: VideoProgress,
  warnings: string[]
): VideoExportResult {
  if (!result.ok) {
    log('Video export: FFmpeg failed', { args, stderr: result.stderr })
    rmSync(tempVideo, { force: true })
    if (/No space left/i.test(result.stderr)) {
      return { ok: false, message: `${VIDEO_FILE} could not be made because the disk is full. Free up some space, then click Export again.` }
    }
    return {
      ok: false,
      message: `${VIDEO_FILE} could not be made. Try Export again. If it keeps happening, send the log file to the person who set up Demo Trainer.`
    }
  }
  try {
    renameSync(tempVideo, join(outDir, VIDEO_FILE))
  } catch (err) {
    log('Video export: could not replace training.mp4', err)
    rmSync(tempVideo, { force: true })
    return { ok: false, message: plainWriteError(err, VIDEO_FILE) }
  }
  onProgress('video', 1)
  return { ok: true, warnings }
}

const SLIDES_DIR = 'slideshow.tmp'

/**
 * Phase 9, imported guides: a slideshow. Each step's picture (with its red box, when shown)
 * stays on screen while its Windows voice reads the voice text, with subtitles, then the next.
 */
async function exportSlideshow(
  ffmpegPath: string,
  ffmpegVersion: string,
  folder: string,
  outDir: string,
  project: ProjectFile,
  images: StepImages,
  onProgress: VideoProgress
): Promise<VideoExportResult> {
  const warnings: string[] = []
  onProgress('voices', 0)
  const voiced = await ensureVoices(folder, project.steps)
  if (!voiced.ok) return { ok: false, message: voiced.message }
  const durations = new Map([...voiced.voices].map(([id, v]) => [id, v.duration]))
  const timeline = buildSlideshowTimeline(project.steps, durations)
  const silent = project.steps.filter((s) => !durations.has(s.id)).length
  if (silent > 0) {
    warnings.push(`${silent} ${silent === 1 ? 'step has' : 'steps have'} no voice text, so ${silent === 1 ? 'its picture is' : 'their pictures are'} shown for a few seconds with no voice.`)
  }
  onProgress('voices', 1)

  const srtPath = join(outDir, SRT_FILE)
  const slidesDir = join(outDir, SLIDES_DIR)
  try {
    writeFileSync(`${srtPath}.tmp`, buildSrt(timeline.cues), 'utf8')
    renameSync(`${srtPath}.tmp`, srtPath)
    rmSync(slidesDir, { recursive: true, force: true })
    mkdirSync(slidesDir, { recursive: true })
  } catch (err) {
    log(`Slideshow: could not write ${srtPath} or ${slidesDir}`, err)
    rmSync(`${srtPath}.tmp`, { force: true })
    return { ok: false, message: plainWriteError(err, SRT_FILE) }
  }

  // One input per slide: the picture (looped for its duration), or plain white if it is missing.
  const inputs: string[] = []
  for (const [i, slide] of timeline.slides.entries()) {
    const image = images.get(slide.stepId)
    const seconds = slide.duration.toFixed(3)
    if (image) {
      const file = join(slidesDir, `slide_${String(i + 1).padStart(3, '0')}.png`)
      writeFileSync(file, image.highlightedPng)
      inputs.push('-loop', '1', '-framerate', String(30), '-t', seconds, '-i', file)
    } else {
      inputs.push('-f', 'lavfi', '-t', seconds, '-i', `color=c=white:s=${SLIDESHOW_SIZE.width}x${SLIDESHOW_SIZE.height}:r=30`)
    }
  }
  const voiceFiles = timeline.voices.map((v) => join(folder, ...voiced.voices.get(v.stepId)!.file.split('/')))
  const filterPath = join(outDir, FILTER_FILE)
  const tempVideo = join(outDir, TEMP_VIDEO)
  writeFileSync(filterPath, buildSlideshowFilter(timeline, SLIDESHOW_SIZE, timeline.cues.length > 0), 'utf8')
  const args = [
    '-hide_banner',
    '-y',
    '-nostdin',
    ...inputs,
    '-f',
    'lavfi',
    '-i',
    'anullsrc=r=48000:cl=stereo',
    ...voiceFiles.flatMap((f) => ['-i', f]),
    ...filterScriptArgs(ffmpegVersion, FILTER_FILE),
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '22',
    '-tune',
    'stillimage',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-movflags',
    '+faststart',
    '-t',
    timeline.duration.toFixed(3),
    '-progress',
    'pipe:1',
    '-nostats',
    tempVideo
  ]
  onProgress('video', 0)
  log(`Slideshow export: ${timeline.slides.length} slides, ${timeline.voices.length} voices, ${timeline.duration}s`)
  const result = await runFfmpeg(ffmpegPath, args, outDir, timeline.duration, (f) => onProgress('video', f))
  rmSync(filterPath, { force: true })
  rmSync(slidesDir, { recursive: true, force: true })
  return finishVideo(result, args, tempVideo, outDir, onProgress, warnings)
}
