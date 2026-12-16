// Microphones: the list (from FFmpeg, so it matches what the recorder can use)
// and the live level meter on the start screen.
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import type { MicLevel, MicListResult } from '@shared/api'
import { isDigitalSilence, levelMeterArgs, levelToMeter, MIC_SILENT_MESSAGE, micOpenProblem, parseDshowMicrophones, parsePeakLevels } from '@shared/microphone'
import { findFfmpeg } from './ffmpeg'
import { log } from './log'

export const NO_MICROPHONE_MESSAGE =
  'No microphone was found. Plug in a microphone or headset, then click "Check again". If one is plugged in, Windows may be blocking it: open Settings → Privacy & security → Microphone and turn on "Let desktop apps access your microphone".'

export async function listMicrophones(): Promise<MicListResult> {
  const ffmpeg = await findFfmpeg()
  if (!ffmpeg.ok) return { ok: false, message: ffmpeg.message }
  return new Promise((resolve) => {
    // This command always "fails" (there is no device called dummy); the list is in its output.
    execFile(
      ffmpeg.path,
      ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'],
      { windowsHide: true, timeout: 15000 },
      (_err, _stdout, stderr) => {
        const microphones = parseDshowMicrophones(stderr)
        if (microphones.length === 0) {
          log('No microphones found', stderr)
          resolve({ ok: false, message: NO_MICROPHONE_MESSAGE })
        } else resolve({ ok: true, microphones })
      }
    )
  })
}

/** Seconds of complete silence before we say Windows may be blocking the microphone. */
const SILENCE_WARNING_READINGS = 20 // about 2 seconds

/** Runs FFmpeg on one microphone and reports how loud it is, about 10 times a second. */
export class LevelMeter {
  private child: ChildProcess | null = null
  private generation = 0

  constructor(private send: (level: MicLevel) => void) {}

  async start(name: string): Promise<void> {
    this.stop()
    const generation = ++this.generation
    const ffmpeg = await findFfmpeg()
    if (generation !== this.generation) return
    if (!ffmpeg.ok) {
      this.send({ kind: 'error', message: ffmpeg.message })
      return
    }
    const child = spawn(ffmpeg.path, levelMeterArgs(name), { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    this.child = child
    let stderr = ''
    let pending = ''
    const recent: number[] = []
    let warnedSilent = false
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk: string) => {
      if (generation !== this.generation) return
      stderr = (stderr + chunk).slice(-8000)
      pending += chunk
      const cut = pending.lastIndexOf('\n')
      if (cut < 0) return
      const levels = parsePeakLevels(pending.slice(0, cut))
      pending = pending.slice(cut + 1)
      for (const level of levels) {
        recent.push(level)
        if (recent.length > SILENCE_WARNING_READINGS) recent.shift()
      }
      if (levels.length === 0) return
      if (!warnedSilent && recent.length >= SILENCE_WARNING_READINGS && isDigitalSilence(recent)) {
        warnedSilent = true
        this.send({ kind: 'silent', message: MIC_SILENT_MESSAGE })
      } else if (warnedSilent && !isDigitalSilence(recent)) {
        warnedSilent = false
      }
      if (!warnedSilent) this.send({ kind: 'level', meter: levelToMeter(levels[levels.length - 1]) })
    })
    child.once('exit', (code) => {
      if (generation !== this.generation) return
      this.child = null
      log(`Level meter for "${name}" stopped (exit code ${code})`, stderr.slice(-3000))
      this.send({ kind: 'error', message: micOpenProblem(stderr, name) })
    })
    child.once('error', (err) => {
      log('Level meter could not start FFmpeg', err)
    })
  }

  stop(): void {
    this.generation++
    if (this.child) {
      this.child.kill()
      this.child = null
    }
  }
}
