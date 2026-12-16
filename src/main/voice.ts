// The built-in Windows voice (System.Speech), started through Windows PowerShell.
// One .wav per step in the project's audio/ folder. A voice is made again only
// when its text changes (audio/voices.json remembers which text each file has).
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseJsonText } from '@shared/project'
import { AUDIO_DIR, speakableText, VOICE_ENGINE, VOICE_MANIFEST, voiceRelativePath, wavDurationSeconds } from '@shared/voice'
import { MY_VOICE_FILE } from '@shared/microphone'
import { findFfmpeg } from './ffmpeg'
import { log } from './log'

export interface StepVoice {
  /** Relative path inside the project, e.g. "audio/step-a1b2.wav". */
  file: string
  /** Seconds. */
  duration: number
}

export type VoicesResult =
  | { ok: true; voices: Map<string, StepVoice> }
  | { ok: false; message: string }

interface Manifest {
  [stepId: string]: { file: string; text_hash: string; duration: number }
}

export const VOICE_FAILED_MESSAGE =
  "The Windows voice could not speak this step. Check that the text isn't empty, then try again. If it keeps happening, check that Windows has a voice installed: Settings → Time & language → Speech."

// Reads the job list (a UTF-8 JSON file named in DT_VOICE_JOBS), speaks each text
// into its .wav file with a US English voice, and prints OK:<n> or FAIL:<n>:<reason> per job.
const SPEAK_SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Speech
$parsed = ConvertFrom-Json ([System.IO.File]::ReadAllText($env:DT_VOICE_JOBS, [System.Text.Encoding]::UTF8))
$jobs = @($parsed)
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$us = $s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'en-US' } | Select-Object -First 1
if ($us) { $s.SelectVoice($us.VoiceInfo.Name) }
[Console]::Out.WriteLine('VOICE:' + $s.Voice.Name)
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(22050, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
for ($i = 0; $i -lt $jobs.Count; $i++) {
  try {
    $s.SetOutputToWaveFile([string]$jobs[$i].out, $fmt)
    $s.Speak([string]$jobs[$i].text)
    $s.SetOutputToNull()
    [Console]::Out.WriteLine('OK:' + $i)
  } catch {
    try { $s.SetOutputToNull() } catch {}
    [Console]::Out.WriteLine('FAIL:' + $i + ':' + ($_.Exception.Message -replace '[\\r\\n]+', ' '))
  }
}
$s.Dispose()
`

function powershellPath(): string {
  const root = process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows'
  return join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

class VoiceTimeoutError extends Error {}

function hash(text: string): string {
  return createHash('sha1').update(`${VOICE_ENGINE}\n${text}`, 'utf8').digest('hex')
}

function readManifest(folder: string): Manifest {
  const file = join(folder, ...VOICE_MANIFEST.split('/'))
  if (!existsSync(file)) return {}
  try {
    const parsed = parseJsonText(readFileSync(file, 'utf8'))
    if (parsed.ok && typeof parsed.value === 'object' && parsed.value !== null && !Array.isArray(parsed.value)) return parsed.value as Manifest
  } catch (err) {
    log(`Voice: could not read ${file}, the voices will be made again`, err)
  }
  return {}
}

function writeManifest(folder: string, manifest: Manifest): void {
  const file = join(folder, ...VOICE_MANIFEST.split('/'))
  writeFileSync(`${file}.tmp`, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  renameSync(`${file}.tmp`, file)
}

interface Job {
  text: string
  out: string
}

/** Runs PowerShell once for all jobs. Returns the index of every job that worked. */
function speak(jobs: Job[]): Promise<Set<number>> {
  return new Promise((resolve, reject) => {
    const jobFile = join(tmpdir(), `demo-trainer-voice-${process.pid}-${Date.now()}.json`)
    writeFileSync(jobFile, JSON.stringify(jobs), 'utf8')
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SPEAK_SCRIPT, 'utf16le').toString('base64')]
    execFile(
      powershellPath(),
      args,
      {
        windowsHide: true,
        // Starting PowerShell takes a few seconds; each step takes a few more.
        timeout: 30000 + jobs.length * 15000,
        killSignal: 'SIGKILL',
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, DT_VOICE_JOBS: jobFile }
      },
      (err, stdout, stderr) => {
        rmSync(jobFile, { force: true })
        const ok = new Set<number>()
        for (const line of stdout.split(/\r?\n/)) {
          const m = /^OK:(\d+)$/.exec(line.trim())
          if (m) ok.add(Number(m[1]))
          else if (line.startsWith('FAIL:') || line.startsWith('VOICE:')) log(`Voice: ${line.trim()}`)
        }
        if (err && ok.size === 0) {
          const timedOut = (err as { killed?: boolean }).killed === true
          log(timedOut ? 'Voice: PowerShell took too long and was stopped' : 'Voice: PowerShell failed', { error: err.message, stderr })
          reject(timedOut ? new VoiceTimeoutError() : err)
          return
        }
        if (stderr.trim()) log('Voice: PowerShell said', stderr)
        resolve(ok)
      }
    )
  })
}

// One voice job at a time, so Play and Export never write the same file together.
let queue: Promise<unknown> = Promise.resolve()
function serially<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task)
  queue = next.catch(() => undefined)
  return next
}

/**
 * Makes sure every step with voice text has an up-to-date .wav, making only the missing
 * or changed ones. Steps with empty voice text get no voice.
 */
export function ensureVoices(folder: string, steps: { id: string; narration_text: string }[]): Promise<VoicesResult> {
  return serially(() => ensureVoicesNow(folder, steps))
}

async function ensureVoicesNow(folder: string, steps: { id: string; narration_text: string }[]): Promise<VoicesResult> {
  try {
    mkdirSync(join(folder, AUDIO_DIR), { recursive: true })
  } catch (err) {
    log(`Voice: could not create the audio folder in ${folder}`, err)
    return { ok: false, message: "The audio folder could not be created inside the project folder. Check that the folder isn't read-only, then try again." }
  }
  const manifest = readManifest(folder)
  const voices = new Map<string, StepVoice>()
  const todo: { id: string; text: string; textHash: string; rel: string; full: string; temp: string }[] = []

  for (const step of steps) {
    const text = speakableText(step.narration_text)
    if (!text) continue
    const textHash = hash(text)
    const rel = voiceRelativePath(step.id, createHash('sha1').update(step.id).digest('hex').slice(0, 8))
    const full = join(folder, ...rel.split('/'))
    const known = manifest[step.id]
    if (known && known.text_hash === textHash && known.file === rel && known.duration > 0 && existsSync(full)) {
      voices.set(step.id, { file: rel, duration: known.duration })
    } else {
      todo.push({ id: step.id, text, textHash, rel, full, temp: `${full}.tmp.wav` })
    }
  }

  if (todo.length > 0) {
    log(`Voice: making ${todo.length} voice ${todo.length === 1 ? 'file' : 'files'} in ${folder}`)
    let done: Set<number>
    try {
      done = await speak(todo.map((t) => ({ text: t.text, out: t.temp })))
    } catch (err) {
      for (const t of todo) rmSync(t.temp, { force: true })
      if (err instanceof VoiceTimeoutError) {
        return {
          ok: false,
          message: 'The Windows voice took too long and was stopped. Try again. If it keeps happening, restart your PC, then try again.'
        }
      }
      return {
        ok: false,
        message:
          'The Windows voice could not be started. Check that Windows PowerShell is not blocked on this PC, then try again. If it keeps happening, send the log file to the person who set up Demo Trainer.'
      }
    }
    const failed: string[] = []
    todo.forEach((t, i) => {
      const duration = done.has(i) && existsSync(t.temp) ? wavDurationSeconds(readFileSync(t.temp)) : null
      if (duration === null || duration <= 0) {
        rmSync(t.temp, { force: true })
        failed.push(t.id)
        return
      }
      try {
        renameSync(t.temp, t.full)
      } catch (err) {
        log(`Voice: could not replace ${t.full}`, err)
        rmSync(t.temp, { force: true })
        failed.push(t.id)
        return
      }
      manifest[t.id] = { file: t.rel, text_hash: t.textHash, duration: Math.round(duration * 1000) / 1000 }
      voices.set(t.id, { file: t.rel, duration: manifest[t.id].duration })
    })
    try {
      writeManifest(folder, manifest)
    } catch (err) {
      log(`Voice: could not save ${VOICE_MANIFEST}`, err)
    }
    if (failed.length > 0) {
      const which = steps.map((s, i) => (failed.includes(s.id) ? i + 1 : 0)).filter((n) => n > 0)
      return {
        ok: false,
        message: `The Windows voice could not speak ${which.length === 1 ? `step ${which[0]}` : `steps ${which.join(', ')}`}. Check that the voice text has normal words in it, then try again. If a voice file is open in another program, close it.`
      }
    }
  }
  return { ok: true, voices }
}

/** Cuts one step's part out of your recorded voice (my_voice.wav), for the Play button. */
export async function myVoiceClip(folder: string, start: number, end: number): Promise<{ ok: true; wav: Uint8Array } | { ok: false; message: string }> {
  const file = join(folder, MY_VOICE_FILE)
  if (!existsSync(file)) {
    return { ok: false, message: 'Your recorded voice (my_voice.wav) is missing from the project folder. Choose "Use AI voice (Windows)", or copy the whole project folder again.' }
  }
  const ffmpeg = await findFfmpeg()
  if (!ffmpeg.ok) return { ok: false, message: ffmpeg.message }
  const from = Math.max(0, start)
  const length = Math.max(0.1, end - from)
  return new Promise((resolve) => {
    execFile(
      ffmpeg.path,
      ['-hide_banner', '-v', 'error', '-ss', from.toFixed(3), '-t', length.toFixed(3), '-i', file, '-f', 'wav', 'pipe:1'],
      { windowsHide: true, timeout: 30000, encoding: 'buffer', maxBuffer: 200 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err || stdout.length <= 44) {
          log('Could not cut the step from my_voice.wav', { error: err?.message, stderr: stderr.toString() })
          resolve({ ok: false, message: 'This part of your recorded voice could not be played. Try again. If it keeps happening, restart Demo Trainer.' })
        } else resolve({ ok: true, wav: new Uint8Array(stdout) })
      }
    )
  })
}

/** Makes (if needed) and reads one step's voice, for the Play button. */
export async function voiceForStep(folder: string, stepId: string, narration: string): Promise<{ ok: true; wav: Uint8Array } | { ok: false; message: string }> {
  if (!speakableText(narration)) return { ok: false, message: 'This step has no voice text yet. Type what the narrator should say, then click Play.' }
  const result = await ensureVoices(folder, [{ id: stepId, narration_text: narration }])
  if (!result.ok) return { ok: false, message: result.message.includes('could not speak step') ? VOICE_FAILED_MESSAGE : result.message }
  const voice = result.voices.get(stepId)
  if (!voice) return { ok: false, message: VOICE_FAILED_MESSAGE }
  try {
    const wav = new Uint8Array(readFileSync(join(folder, ...voice.file.split('/'))))
    log(`Voice: playing ${voice.file} (${voice.duration} s)`)
    return { ok: true, wav }
  } catch (err) {
    log(`Voice: could not read ${voice.file}`, err)
    return { ok: false, message: VOICE_FAILED_MESSAGE }
  }
}
