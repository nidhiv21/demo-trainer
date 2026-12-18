// Project folders: Quick steps, Load steps, and showing project files to the screens.
import { dialog, net, protocol, type BrowserWindow } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { LoadedProject, OpenProjectResult, PickProjectResult, ProjectFolderInfo, SaveResult, StepsResult } from '@shared/api'
import {
  buildQuickSteps,
  checkEventsFile,
  isImported,
  parseJsonText,
  PROJECT_FILE,
  validateProject,
  type ProjectFile
} from '@shared/project'
import { MY_VOICE_FILE } from '@shared/microphone'
import { log, logFilePath } from './log'
import { projectsRoot } from './recorder'

export const EVENTS_FILE = 'events.json'
export const ASSET_SCHEME = 'demo-project'

/** Folders the screens may work with: ones recorded here or chosen by the user. */
const knownFolders = new Map<string, string>() // folder key -> token
const tokenToFolder = new Map<string, string>()
let currentFolder: string | null = null

function folderKey(folder: string): string {
  return resolve(folder).toLowerCase()
}

/** Remembers a folder so the screens can use it, and makes it the current project. */
export function rememberFolder(folder: string): void {
  const full = resolve(folder)
  const key = folderKey(full)
  if (!knownFolders.has(key)) {
    const token = randomBytes(8).toString('hex')
    knownFolders.set(key, token)
    tokenToFolder.set(token, full)
  }
  currentFolder = full
}

function isKnown(folder: string): boolean {
  return typeof folder === 'string' && knownFolders.has(folderKey(folder))
}

function assetBase(folder: string): string {
  return `${ASSET_SCHEME}://${knownFolders.get(folderKey(folder))}/`
}

/** Must run before the app is ready. */
export function registerAssetScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: ASSET_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }])
}

/** Serves files from known project folders only, e.g. demo-project://<token>/screenshots/click_001.png */
export function handleAssetProtocol(): void {
  protocol.handle(ASSET_SCHEME, (request) => {
    try {
      const url = new URL(request.url)
      const folder = tokenToFolder.get(url.hostname)
      if (!folder) return new Response('Not found', { status: 404 })
      const parts = decodeURIComponent(url.pathname).split('/').filter(Boolean)
      const full = resolve(folder, ...parts)
      const rel = relative(folder, full)
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) return new Response('Not allowed', { status: 403 })
      return net.fetch(pathToFileURL(full).toString())
    } catch (err) {
      log(`Could not serve ${request.url}`, err)
      return new Response('Error', { status: 500 })
    }
  })
}

function folderInfo(folder: string): ProjectFolderInfo | null {
  const hasProject = existsSync(join(folder, PROJECT_FILE))
  const hasEvents = existsSync(join(folder, EVENTS_FILE))
  if (!hasProject && !hasEvents) return null
  let clickCount: number | null = null
  if (hasEvents) {
    const parsed = readJson(join(folder, EVENTS_FILE))
    const events = parsed.ok ? checkEventsFile(parsed.value) : null
    clickCount = events ? events.clicks.length : null
  }
  return { folder, clickCount, hasProject }
}

const NOT_A_PROJECT =
  "This folder isn't a Demo Trainer project. Choose the demo's own folder: the one that has recording.mp4 and events.json in it (for example a folder named like 2026-12-15_1030_demo)."

export async function pickProject(
  mode: 'current' | 'choose',
  parent: BrowserWindow | null,
  lastRecorded: string | null
): Promise<PickProjectResult> {
  let folder = mode === 'current' ? (currentFolder ?? lastRecorded) : null
  if (folder && !existsSync(folder)) folder = null
  if (!folder) {
    const root = projectsRoot()
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a demo project folder',
      defaultPath: existsSync(root) ? root : undefined,
      buttonLabel: 'Use this folder',
      properties: ['openDirectory']
    }
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return { kind: 'cancelled' }
    folder = result.filePaths[0]
  }
  const info = folderInfo(folder)
  if (!info) return { kind: 'error', message: NOT_A_PROJECT }
  rememberFolder(folder)
  return { kind: 'picked', info }
}

export function readJson(file: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return parseJsonText(readFileSync(file, 'utf8'))
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Writes project.json safely: a temporary file first, then swapped in. */
export function writeProject(folder: string, project: ProjectFile): void {
  const target = join(folder, PROJECT_FILE)
  const temp = `${target}.tmp`
  writeFileSync(temp, JSON.stringify(project, null, 2) + '\n', 'utf8')
  renameSync(temp, target)
}

export function withDetails(message: string): string {
  return `${message}\n\nTechnical details were saved to: ${logFilePath()}`
}

export function makeQuickSteps(folder: string, replace: boolean): StepsResult {
  if (!isKnown(folder)) return { kind: 'error', message: 'Choose the project folder again, then click Quick steps.' }
  const projectPath = join(folder, PROJECT_FILE)
  if (existsSync(projectPath) && !replace) {
    const parsed = readJson(projectPath)
    const steps = parsed.ok && typeof parsed.value === 'object' && parsed.value !== null ? (parsed.value as { steps?: unknown }).steps : null
    return { kind: 'confirm-replace', stepCount: Array.isArray(steps) ? steps.length : 0 }
  }

  const eventsPath = join(folder, EVENTS_FILE)
  if (!existsSync(eventsPath)) {
    return {
      kind: 'error',
      message: 'This folder has no events.json (the click log), so Quick steps has nothing to work from. Choose the folder of a recording made with Demo Trainer.'
    }
  }
  const parsed = readJson(eventsPath)
  const events = parsed.ok ? checkEventsFile(parsed.value) : null
  if (!events) {
    log(`events.json in ${folder} is not usable`, parsed.ok ? parsed.value : parsed.error)
    return { kind: 'error', message: withDetails('The click log (events.json) in this folder is damaged and could not be read. Record the demo again.') }
  }
  if (events.clicks.length === 0) {
    return {
      kind: 'error',
      message: 'No clicks were recorded in this demo, so there are no steps to make. Record the demo again and click on each thing you want to show.'
    }
  }

  const project = buildQuickSteps(events)
  try {
    writeProject(folder, project)
  } catch (err) {
    log(`Could not write project.json in ${folder}`, err)
    return {
      kind: 'error',
      message: withDetails('The steps could not be saved in the project folder. Close any program that has project.json open, check there is free disk space, then try again.')
    }
  }
  log(`Quick steps: ${project.steps.length} steps written to ${projectPath}`)
  return { kind: 'loaded', loaded: describeLoaded(folder, project, []) }
}

export function loadSteps(folder: string): StepsResult {
  if (!isKnown(folder)) return { kind: 'error', message: 'Choose the project folder again, then click Load steps.' }
  const projectPath = join(folder, PROJECT_FILE)
  if (!existsSync(projectPath)) {
    return { kind: 'error', message: 'This folder has no project.json yet. Click Quick steps, or run /process-demo on it.' }
  }
  const parsed = readJson(projectPath)
  if (!parsed.ok) {
    log(`project.json in ${folder} is not valid JSON`, parsed.error)
    return {
      kind: 'error',
      message: withDetails(
        'project.json could not be read because its format is broken. Run /process-demo on this folder again, or click Quick steps to start over (this replaces the steps).'
      )
    }
  }
  const result = validateProject(parsed.value)
  if (!result.ok) {
    log(`project.json in ${folder} has problems`, result.problems)
    const shown = result.problems.slice(0, 6).map((p) => `• ${p}`)
    if (result.problems.length > 6) shown.push(`• …and ${result.problems.length - 6} more.`)
    return {
      kind: 'error',
      message: withDetails(
        `project.json has problems, so the steps could not be loaded:\n${shown.join('\n')}\n\nRun /process-demo on this folder again, or click Quick steps to start over (this replaces the steps).`
      )
    }
  }
  log(`Loaded ${result.project.steps.length} steps from ${projectPath}`)
  return { kind: 'loaded', loaded: describeLoaded(folder, result.project, result.warnings) }
}

export function describeLoaded(folder: string, project: ProjectFile, warnings: string[]): LoadedProject {
  const missingScreenshots = project.steps
    .filter((s) => !existsSync(join(folder, ...s.screenshot.split('/'))))
    .map((s) => s.id)
  const allWarnings = [...warnings]
  if (missingScreenshots.length > 0) {
    allWarnings.push(
      `${missingScreenshots.length} ${missingScreenshots.length === 1 ? 'screenshot is' : 'screenshots are'} missing from the screenshots folder. Check that the whole project folder was copied or unzipped.`
    )
  }
  if (!isImported(project) && !existsSync(join(folder, ...project.video.split('/')))) {
    allWarnings.push(`The video (${project.video}) is missing from the project folder. Check that the whole project folder was copied or unzipped.`)
  }
  const hasMyVoice = existsSync(join(folder, MY_VOICE_FILE))
  if (project.voice_source === 'mine' && !hasMyVoice) {
    allWarnings.push(
      'This project is set to use your recorded voice, but my_voice.wav is missing from the project folder. Choose "Use AI voice (Windows)", or copy the whole project folder again.'
    )
  }
  return { folder, assetBase: assetBase(folder), project, warnings: allWarnings, missingScreenshots, hasMyVoice }
}

/** Saves the edited steps. The project is checked again first, so a bad file is never written. */
export function saveProject(folder: string, data: unknown): SaveResult {
  if (!isKnown(folder)) return { kind: 'error', message: 'Demo Trainer lost track of this project folder. Click Open project, choose the folder again, and redo your last changes.' }
  if (!existsSync(folder)) {
    return {
      kind: 'error',
      message: 'The project folder is no longer where it was (it may have been moved or deleted). Put it back, then click Save again. Or click Open project and choose its new place (unsaved changes will be lost).'
    }
  }
  const result = validateProject(data)
  if (!result.ok) {
    log(`Refused to save project.json in ${folder}`, result.problems)
    return { kind: 'error', message: withDetails(`The steps could not be saved because something in them is not right:\n${result.problems.slice(0, 6).map((p) => `• ${p}`).join('\n')}`) }
  }
  const project = result.project
  try {
    writeProject(folder, project)
  } catch (err) {
    log(`Could not write project.json in ${folder}`, err)
    return {
      kind: 'error',
      message: withDetails('The steps could not be saved. Close any program that has project.json open, check there is free disk space, then click Save again.')
    }
  }
  log(`Saved ${project.steps.length} steps to ${join(folder, PROJECT_FILE)}`)
  return { kind: 'saved', project }
}

/** Open project: choose a folder; if it has steps, load them straight away. */
export async function openProject(parent: BrowserWindow | null): Promise<OpenProjectResult> {
  const picked = await pickProject('choose', parent, null)
  if (picked.kind !== 'picked') return picked
  if (!picked.info.hasProject) return { kind: 'needs-steps', info: picked.info }
  const loaded = loadSteps(picked.info.folder)
  if (loaded.kind === 'loaded') return loaded
  if (loaded.kind === 'error') return loaded
  return { kind: 'needs-steps', info: picked.info }
}

export function ensureFolderIsKnown(folder: string): boolean {
  return isKnown(folder)
}

