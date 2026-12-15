// Recording: FFmpeg records the main monitor, uiohook logs the clicks, and
// after Stop we cut one screenshot per click and write the project files.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { uIOhook, type UiohookMouseEvent } from 'uiohook-napi'
import type { RecorderState } from '@shared/api'
import {
  buildClickEvents,
  buttonName,
  parseFfmpegDuration,
  parseFfmpegStartTime,
  projectFolderName,
  SCREENSHOT_OFFSET_SECONDS,
  uniqueName,
  type EventsFile,
  type RawClick,
  type Rect
} from '@shared/recording'
import { buildStepsRequest } from '@shared/stepsRequest'
import { findFfmpeg } from './ffmpeg'
import { log, logFilePath } from './log'

export interface RecorderWindows {
  hideMain(): Promise<void>
  showMain(): void
  showToolbar(): Promise<void>
  /** The Stop toolbar's area in physical screen pixels, or null if it isn't open. */
  toolbarScreenRect(): Rect | null
  closeToolbar(): void
  /** The main monitor's area in physical screen pixels. */
  mainMonitorScreenRect(): Rect
}

export function projectsRoot(): string {
  return join(homedir(), 'DemoTrainer', 'Projects')
}

const VIDEO_FILE = 'recording.mp4'
const FRAME_RATE = 30

export class Recorder {
  private state: RecorderState = { kind: 'idle' }
  private ffmpegPath = ''
  private ffmpeg: ChildProcess | null = null
  private stderr = ''
  private folder: string | null = null
  private captureRect: Rect = { x: 0, y: 0, width: 0, height: 0 }
  private videoStartEpoch = 0
  private clicks: RawClick[] = []
  private lastFolder: string | null = null

  constructor(
    private windows: RecorderWindows,
    private onState: (state: RecorderState) => void
  ) {}

  getState(): RecorderState {
    return this.state
  }

  getLastFolder(): string | null {
    return this.lastFolder
  }

  reset(): void {
    if (this.state.kind === 'finished' || this.state.kind === 'error') this.setState({ kind: 'idle' })
  }

  private setState(state: RecorderState): void {
    this.state = state
    this.onState(state)
  }

  private fail(userMessage: string, detail?: unknown): void {
    log(`Recording problem: ${userMessage}`, detail)
    this.windows.closeToolbar()
    this.windows.showMain()
    this.setState({ kind: 'error', message: `${userMessage}\n\nTechnical details were saved to: ${logFilePath()}` })
  }

  async start(): Promise<void> {
    if (this.state.kind !== 'idle' && this.state.kind !== 'finished' && this.state.kind !== 'error') return
    this.setState({ kind: 'starting' })

    const ffmpeg = await findFfmpeg()
    if (!ffmpeg.ok) {
      this.fail(ffmpeg.message)
      return
    }
    this.ffmpegPath = ffmpeg.path

    // 1. Create the project folder.
    try {
      const root = projectsRoot()
      mkdirSync(root, { recursive: true })
      const name = uniqueName(projectFolderName(new Date()), (n) => existsSync(join(root, n)))
      this.folder = join(root, name)
      mkdirSync(join(this.folder, 'screenshots'), { recursive: true })
    } catch (err) {
      this.fail(`The project folder could not be created in ${projectsRoot()}. Check that you can save files there, then try again.`, err)
      return
    }

    // 2. Hide the app so it isn't in the video, then start FFmpeg.
    await this.windows.hideMain()
    this.captureRect = this.windows.mainMonitorScreenRect()
    const r = this.captureRect
    const args = [
      '-hide_banner',
      '-y',
      '-f', 'gdigrab',
      '-framerate', String(FRAME_RATE),
      '-draw_mouse', '1',
      '-offset_x', String(r.x),
      '-offset_y', String(r.y),
      '-video_size', `${r.width}x${r.height}`,
      '-i', 'desktop',
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', '20',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      join(this.folder, VIDEO_FILE)
    ]
    log('Starting FFmpeg recording', { args })
    this.stderr = ''
    this.clicks = []
    const child = spawn(this.ffmpegPath, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] })
    this.ffmpeg = child
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk: string) => {
      // Keep the start of the output (stream info) and a bounded tail.
      this.stderr = this.stderr.length < 20000 ? this.stderr + chunk : this.stderr.slice(0, 10000) + this.stderr.slice(-8000) + chunk
    })

    const start = await this.waitForVideoStart(child)
    if (start === null) {
      child.kill()
      this.ffmpeg = null
      this.removeFolder()
      this.fail('The screen recording could not start. Close other screen recorders and try again.', this.stderr)
      return
    }
    this.videoStartEpoch = start
    child.on('exit', (code) => {
      if (this.state.kind === 'recording') {
        this.fail('The screen recording stopped unexpectedly. The video may be incomplete. Try recording again.', `exit code ${code}\n${this.stderr.slice(-4000)}`)
      }
    })

    // 3. Log clicks and show the Stop button.
    uIOhook.on('mousedown', this.onMouseDown)
    try {
      uIOhook.start()
    } catch (err) {
      child.stdin?.write('q')
      this.fail('Mouse clicks could not be logged. Restart Demo Trainer and try again.', err)
      return
    }
    await this.windows.showToolbar()
    this.setState({ kind: 'recording', startedAtMs: Date.now() })
    log(`Recording started in ${this.folder}`, { captureRect: r, videoStartEpoch: start })
  }

  private onMouseDown = (e: UiohookMouseEvent): void => {
    this.clicks.push({
      epochMs: Date.now(),
      screenX: e.x,
      screenY: e.y,
      button: buttonName(e.button),
      clickCount: typeof e.clicks === 'number' && e.clicks > 0 ? e.clicks : 1
    })
  }

  private waitForVideoStart(child: ChildProcess): Promise<number | null> {
    return new Promise((resolve) => {
      let done = false
      const finish = (value: number | null): void => {
        if (done) return
        done = true
        clearInterval(timer)
        clearTimeout(timeout)
        resolve(value)
      }
      // FFmpeg prints "start: <seconds since 1970>" once the first frame is grabbed.
      const timer = setInterval(() => {
        const start = parseFfmpegStartTime(this.stderr)
        if (start !== null && /frame=|Output #0/.test(this.stderr)) finish(start)
      }, 50)
      const timeout = setTimeout(() => finish(null), 15000)
      child.once('exit', () => finish(null))
      child.once('error', () => finish(null))
    })
  }

  async stop(): Promise<void> {
    if (this.state.kind !== 'recording' || !this.folder || !this.ffmpeg) return
    const folder = this.folder
    const child = this.ffmpeg
    const ignoreRects: Rect[] = []
    const toolbarRect = this.windows.toolbarScreenRect()
    if (toolbarRect) ignoreRects.push(toolbarRect)

    uIOhook.removeListener('mousedown', this.onMouseDown)
    try {
      uIOhook.stop()
    } catch (err) {
      log('uIOhook.stop failed', err)
    }
    this.setState({ kind: 'saving', done: 0, total: 0 })
    this.windows.closeToolbar()
    this.windows.showMain()

    // 1. Ask FFmpeg to finish the file cleanly ("q"), and wait for it.
    const exitCode = await new Promise<number | null>((resolve) => {
      const killTimer = setTimeout(() => child.kill(), 20000)
      child.once('exit', (code) => {
        clearTimeout(killTimer)
        resolve(code)
      })
      child.stdin?.write('q')
      child.stdin?.end()
    })
    this.ffmpeg = null
    const videoPath = join(folder, VIDEO_FILE)
    if (!existsSync(videoPath) || statSync(videoPath).size === 0) {
      this.fail('The video was not saved. Check there is free disk space, then record again.', `exit code ${exitCode}\n${this.stderr.slice(-4000)}`)
      return
    }
    log(`FFmpeg finished with exit code ${exitCode}`)

    try {
      // 2. Work out the clicks in video time.
      const duration = await this.videoDuration(videoPath)
      const clicks = buildClickEvents(this.clicks, {
        videoStartEpochSeconds: this.videoStartEpoch,
        duration,
        captureRect: this.captureRect,
        ignoreRects
      })
      log(`Clicks: ${this.clicks.length} logged, ${clicks.length} kept`, { ignoreRects })

      // 3. One screenshot per click, just before it.
      this.setState({ kind: 'saving', done: 0, total: clicks.length })
      for (const click of clicks) {
        await this.extractFrame(videoPath, click.screenshot_time, join(folder, ...click.screenshot.split('/')))
        this.setState({ kind: 'saving', done: click.index, total: clicks.length })
      }

      // 4. events.json and steps_request.md (relative paths only).
      const events: EventsFile = {
        schema_version: 1,
        created_at: new Date(this.videoStartEpoch * 1000).toISOString(),
        video: VIDEO_FILE,
        video_size: { width: this.captureRect.width, height: this.captureRect.height },
        duration,
        screenshot_offset: SCREENSHOT_OFFSET_SECONDS,
        clicks
      }
      writeFileSync(join(folder, 'events.json'), JSON.stringify(events, null, 2) + '\n', 'utf8')
      writeFileSync(join(folder, 'steps_request.md'), buildStepsRequest(events), 'utf8')

      this.lastFolder = folder
      this.setState({ kind: 'finished', folder, clickCount: clicks.length, duration })
      log(`Project saved: ${folder}`)
    } catch (err) {
      this.fail(`The video was saved in ${folder}, but the screenshots could not be made. Try recording again.`, err)
    }
  }

  private runFfmpeg(args: string[]): Promise<{ code: number | null; stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.ffmpegPath, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
      let stderr = ''
      child.stderr?.setEncoding('utf8')
      child.stderr?.on('data', (c: string) => (stderr += c))
      child.once('error', reject)
      child.once('exit', (code) => resolve({ code, stderr }))
    })
  }

  private async videoDuration(videoPath: string): Promise<number> {
    // "ffmpeg -i file" with no output prints the file info (and exits with an error code, which is expected).
    const { stderr } = await this.runFfmpeg(['-hide_banner', '-i', videoPath])
    const duration = parseFfmpegDuration(stderr)
    if (duration === null) throw new Error(`Could not read the video duration:\n${stderr}`)
    return duration
  }

  private async extractFrame(videoPath: string, time: number, outPath: string): Promise<void> {
    const { code, stderr } = await this.runFfmpeg([
      '-hide_banner', '-y',
      '-ss', time.toFixed(3),
      '-i', videoPath,
      '-frames:v', '1',
      '-update', '1',
      outPath
    ])
    if (code !== 0 || !existsSync(outPath)) throw new Error(`Screenshot at ${time}s failed (exit ${code}):\n${stderr.slice(-3000)}`)
  }

  private removeFolder(): void {
    if (!this.folder) return
    try {
      rmSync(this.folder, { recursive: true, force: true })
    } catch (err) {
      log('Could not remove the unused project folder', err)
    }
    this.folder = null
  }

  /** Called when the app quits: never leave FFmpeg running. */
  shutdown(): void {
    try {
      uIOhook.stop()
    } catch {
      // not running
    }
    if (this.ffmpeg) {
      this.ffmpeg.stdin?.write('q')
      setTimeout(() => this.ffmpeg?.kill(), 3000)
    }
  }
}
