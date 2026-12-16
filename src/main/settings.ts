// This PC's own choices (Record my voice, which microphone, the speech model file).
// Kept in the app's data folder, never in a project folder, so zipping a project
// never shares them.
import { app } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseJsonText } from '@shared/project'
import { log } from './log'

export interface Settings {
  recordVoice: boolean
  /** The microphone's Windows name, or null for "the first one found". */
  microphone: string | null
  /** A speech model file chosen with "Choose speech model file", or null. */
  speechModel: string | null
}

const DEFAULTS: Settings = { recordVoice: false, microphone: null, speechModel: null }

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export function readSettings(): Settings {
  const file = settingsPath()
  if (!existsSync(file)) return { ...DEFAULTS }
  try {
    const parsed = parseJsonText(readFileSync(file, 'utf8'))
    if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null) return { ...DEFAULTS }
    const v = parsed.value as Record<string, unknown>
    return {
      recordVoice: v.recordVoice === true,
      microphone: typeof v.microphone === 'string' && v.microphone ? v.microphone : null,
      speechModel: typeof v.speechModel === 'string' && v.speechModel ? v.speechModel : null
    }
  } catch (err) {
    log('Settings could not be read; using the defaults', err)
    return { ...DEFAULTS }
  }
}

export function updateSettings(changes: Partial<Settings>): Settings {
  const next = { ...readSettings(), ...changes }
  const file = settingsPath()
  try {
    writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2) + '\n', 'utf8')
    renameSync(`${file}.tmp`, file)
  } catch (err) {
    log('Settings could not be saved', err)
  }
  return next
}
