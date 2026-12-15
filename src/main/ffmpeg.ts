// The one place that finds FFmpeg: the bundled copy first, then the system PATH.
import { app } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { FfmpegStatus } from '@shared/api'
import { log } from './log'
import { pathEnvDirs } from '@shared/paths'

export const FFMPEG_NOT_FOUND_MESSAGE =
  "FFmpeg was not found. If you're using the portable version, unzip the whole folder again. Otherwise, install FFmpeg and restart Demo Trainer."

let cached: FfmpegStatus | null = null

/** Where the portable version keeps its own copy of FFmpeg. */
function bundledFfmpegPath(): string {
  const base = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources')
  return join(base, 'ffmpeg', 'ffmpeg.exe')
}

function candidates(): { source: 'bundled' | 'system'; path: string }[] {
  const list: { source: 'bundled' | 'system'; path: string }[] = [{ source: 'bundled', path: bundledFfmpegPath() }]
  for (const dir of pathEnvDirs(process.env.PATH ?? process.env.Path ?? '')) {
    list.push({ source: 'system', path: join(dir, 'ffmpeg.exe') })
  }
  return list
}

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout: 15000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(err)
      else resolve(stdout + stderr)
    })
  })
}

/** Finds a working FFmpeg. The result is remembered until `refresh` is true. */
export async function findFfmpeg(refresh = false): Promise<FfmpegStatus> {
  if (cached && !refresh) return cached
  for (const c of candidates()) {
    if (!existsSync(c.path)) continue
    try {
      const versionText = await run(c.path, ['-hide_banner', '-version'])
      const version = /ffmpeg version (\S+)/.exec(versionText)?.[1] ?? 'unknown'
      const devices = await run(c.path, ['-hide_banner', '-devices'])
      const encoders = await run(c.path, ['-hide_banner', '-encoders'])
      if (!/gdigrab/.test(devices) || !/libx264/.test(encoders)) {
        log(`FFmpeg at ${c.path} lacks gdigrab or libx264, skipping it`)
        continue
      }
      log(`Using ${c.source} FFmpeg ${version}: ${c.path}`)
      cached = { ok: true, source: c.source, path: c.path, version }
      return cached
    } catch (err) {
      log(`FFmpeg at ${c.path} could not be started`, err)
    }
  }
  log('No working FFmpeg found')
  cached = { ok: false, message: FFMPEG_NOT_FOUND_MESSAGE }
  return cached
}
