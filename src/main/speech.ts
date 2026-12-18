// Speech-to-text (optional, free, offline): FFmpeg's built-in whisper filter
// (whisper.cpp) turns my_voice.wav into transcript.json. The app never downloads
// the speech model: it uses the copy bundled with the app, or a file the user chose.
import { app, dialog, type BrowserWindow } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { SpeechStatus } from '@shared/api'
import { parseWhisperJsonLines, TRANSCRIPT_FILE, whisperFilter, type TranscriptFile } from '@shared/transcript'
import { findFfmpeg } from './ffmpeg'
import { log } from './log'
import { readSettings, updateSettings } from './settings'

export const BUNDLED_MODEL_NAME = 'ggml-base.en-q5_1.bin'

function bundledModelPath(): string {
  const base = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources')
  return join(base, 'whisper', BUNDLED_MODEL_NAME)
}

let whisperSupport: { ffmpegPath: string; ok: boolean } | null = null

/** True when this FFmpeg was built with the whisper filter (the "full" builds are). */
async function ffmpegHasWhisper(ffmpegPath: string): Promise<boolean> {
  if (whisperSupport && whisperSupport.ffmpegPath === ffmpegPath) return whisperSupport.ok
  const ok = await new Promise<boolean>((resolve) => {
    execFile(ffmpegPath, ['-hide_banner', '-filters'], { windowsHide: true, timeout: 15000, maxBuffer: 4 * 1024 * 1024 }, (_err, stdout) =>
      resolve(/^\s*\S+\s+whisper\s/m.test(stdout))
    )
  })
  whisperSupport = { ffmpegPath, ok }
  if (!ok) log(`FFmpeg at ${ffmpegPath} has no whisper filter, so speech-to-text is off`)
  return ok
}

/** Where the speech model is: the bundled copy first, then one the user chose. */
function findModel(): { path: string; source: 'bundled' | 'chosen' } | null {
  const bundled = bundledModelPath()
  if (existsSync(bundled)) return { path: bundled, source: 'bundled' }
  const chosen = readSettings().speechModel
  if (chosen && existsSync(chosen)) return { path: chosen, source: 'chosen' }
  return null
}

export async function speechStatus(): Promise<SpeechStatus> {
  const ffmpeg = await findFfmpeg()
  if (!ffmpeg.ok) return { ready: false, canChoose: false, message: ffmpeg.message }
  if (!(await ffmpegHasWhisper(ffmpeg.path))) {
    return {
      ready: false,
      canChoose: false,
      message: "Speech-to-text is off: this PC's FFmpeg can't do it. Your voice is still recorded, and subtitles use each step's voice text instead."
    }
  }
  const model = findModel()
  if (!model) {
    return {
      ready: false,
      canChoose: true,
      message:
        'Speech-to-text is off: the speech model file was not found. Your voice is still recorded, and subtitles use each step\'s voice text instead. To turn it on, click "Choose speech model file" and pick ggml-base.en-q5_1.bin (or ggml-base.en.bin).'
    }
  }
  return { ready: true, model: basename(model.path), source: model.source }
}

export async function chooseSpeechModel(parent: BrowserWindow | null): Promise<SpeechStatus | { cancelled: true }> {
  const options: Electron.OpenDialogOptions = {
    title: 'Choose the speech model file (for example ggml-base.en-q5_1.bin)',
    buttonLabel: 'Use this file',
    properties: ['openFile'],
    filters: [{ name: 'Speech model (whisper)', extensions: ['bin'] }]
  }
  const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
  if (result.canceled || result.filePaths.length === 0) return { cancelled: true }
  updateSettings({ speechModel: result.filePaths[0] })
  log(`Speech model chosen: ${result.filePaths[0]}`)
  return speechStatus()
}

export type TranscribeResult = { ok: true; segments: number } | { ok: false; message: string }

/**
 * Turns the project's recorded voice into transcript.json. Never stops a recording or
 * export from working: a failure only means the subtitles use the steps' text.
 * `voiceFile` is relative to the project folder.
 */
export async function transcribe(folder: string, voiceFile: string): Promise<TranscribeResult> {
  const status = await speechStatus()
  if (!status.ready) return { ok: false, message: status.message }
  const ffmpeg = await findFfmpeg()
  const model = findModel()
  if (!ffmpeg.ok || !model) return { ok: false, message: 'Speech-to-text could not start. Your voice is still in the video.' }
  const voicePath = join(folder, ...voiceFile.split('/'))

  // FFmpeg runs in the model's folder so the model is found by its plain file name
  // (no Windows path escaping inside the filter); the text comes back on FFmpeg's output.
  const args = ['-hide_banner', '-nostats', '-v', 'error', '-i', voicePath, '-af', whisperFilter(basename(model.path)), '-f', 'null', '-']
  const started = Date.now()
  const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(ffmpeg.path, args, { cwd: dirname(model.path), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (c: string) => (stdout += c))
    child.stderr.on('data', (c: string) => (stderr = (stderr + c).slice(-8000)))
    // A very long recording on a slow PC: give up after 20 minutes rather than hang.
    const timer = setTimeout(() => child.kill(), 20 * 60 * 1000)
    child.once('error', (err) => {
      clearTimeout(timer)
      resolve({ code: -1, stdout, stderr: `${stderr}\n${err.message}` })
    })
    child.once('exit', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
  })
  if (result.code !== 0) {
    log('Speech-to-text failed', { code: result.code, stderr: result.stderr })
    return { ok: false, message: 'Your voice could not be turned into text, so the subtitles use each step\'s voice text instead. Your voice is still in the video.' }
  }
  const segments = parseWhisperJsonLines(result.stdout)
  const transcript: TranscriptFile = { schema_version: 1, model: basename(model.path), audio: voiceFile, segments }
  const target = join(folder, TRANSCRIPT_FILE)
  try {
    writeFileSync(`${target}.tmp`, JSON.stringify(transcript, null, 2) + '\n', 'utf8')
    renameSync(`${target}.tmp`, target)
  } catch (err) {
    log(`Could not save ${target}`, err)
    return { ok: false, message: 'The text of your voice could not be saved in the project folder. Check that the folder isn\'t read-only.' }
  }
  log(`Speech-to-text: ${segments.length} segments in ${((Date.now() - started) / 1000).toFixed(1)} s, saved to ${target}`)
  return { ok: true, segments: segments.length }
}
