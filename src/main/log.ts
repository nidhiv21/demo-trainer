// Technical details go to a log file in the app's data folder, never on screen.
import { app } from 'electron'
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

let logFile: string | null = null

export function logFilePath(): string {
  if (!logFile) {
    const dir = join(app.getPath('userData'), 'logs')
    mkdirSync(dir, { recursive: true })
    logFile = join(dir, 'demo-trainer.log')
  }
  return logFile
}

export function log(message: string, detail?: unknown): void {
  let line = `[${new Date().toISOString()}] ${message}`
  if (detail !== undefined) {
    const text = detail instanceof Error ? (detail.stack ?? detail.message) : typeof detail === 'string' ? detail : JSON.stringify(detail)
    line += `\n    ${text.replace(/\n/g, '\n    ')}`
  }
  try {
    appendFileSync(logFilePath(), line + '\n', 'utf8')
  } catch {
    // Logging must never crash the app.
  }
  console.log(line)
}
