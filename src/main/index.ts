import { app, BrowserWindow, dialog, ipcMain, screen, shell } from 'electron'
import { join } from 'node:path'
import { IPC, type RecorderState } from '@shared/api'
import { evenCaptureRect, type Rect } from '@shared/recording'
import { aiSettingsForScreen, changeAiSettings, removeGeminiKey, saveGeminiKey } from './ai'
import { autoWrite } from './autoWrite'
import { EXPORT_FILES, exportPath, exportProject } from './exports'
import { lastSavedZip, saveExportsZip } from './exportZip'
import { importGuide } from './importGuide'
import { tidyText } from './tidyText'
import { findFfmpeg } from './ffmpeg'
import { log, logFilePath } from './log'
import {
  ensureFolderIsKnown,
  handleAssetProtocol,
  loadSteps,
  makeQuickSteps,
  openProject,
  pickProject,
  registerAssetScheme,
  rememberFolder,
  saveProject
} from './project'
import { Recorder } from './recorder'
import { LevelMeter, listMicrophones } from './microphone'
import { readSettings, updateSettings } from './settings'
import { chooseSpeechModel, speechStatus } from './speech'
import { myVoiceClip, voiceForStep } from './voice'

let mainWindow: BrowserWindow | null = null
let toolbarWindow: BrowserWindow | null = null
/** True while the step editor has edits that are not saved yet. */
let unsavedChanges = false

const TOOLBAR_SIZE = { width: 240, height: 64 }

/** The only web pages the app opens (in the user's own browser). */
const HELP_PAGES = {
  'gemini-key': 'https://aistudio.google.com/apikey'
} as const

function loadScreen(win: BrowserWindow, screenName: 'home' | 'toolbar'): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) {
    void win.loadURL(`${devUrl}#${screenName}`)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { hash: screenName })
  }
}

function secureWebPreferences(): Electron.WebPreferences {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true
  }
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 640,
    minWidth: 640,
    minHeight: 480,
    title: 'Demo Trainer',
    autoHideMenuBar: true,
    show: false,
    webPreferences: secureWebPreferences()
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('close', (event) => {
    if (!unsavedChanges || !mainWindow) return
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      title: 'Unsaved changes',
      message: 'You have changes to the steps that are not saved yet.',
      detail: 'Click "Keep editing", then click Save. Or close now and lose those changes.',
      buttons: ['Keep editing', 'Close without saving'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    })
    if (choice === 0) event.preventDefault()
    else unsavedChanges = false
  })
  mainWindow.on('closed', () => (mainWindow = null))
  loadScreen(mainWindow, 'home')
}

function toPhysical(win: BrowserWindow | null, r: Electron.Rectangle): Rect {
  const p = screen.dipToScreenRect(win, r)
  return { x: p.x, y: p.y, width: p.width, height: p.height }
}

const recorder = new Recorder(
  {
    hideMain: async () => {
      mainWindow?.hide()
      // Give Windows a moment to remove the window from the screen.
      await new Promise((r) => setTimeout(r, 400))
    },
    showMain: () => {
      if (!mainWindow) createMainWindow()
      else {
        mainWindow.show()
        mainWindow.focus()
      }
    },
    showToolbar: async () => {
      const area = screen.getPrimaryDisplay().workArea
      toolbarWindow = new BrowserWindow({
        width: TOOLBAR_SIZE.width,
        height: TOOLBAR_SIZE.height,
        x: Math.round(area.x + (area.width - TOOLBAR_SIZE.width) / 2),
        y: area.y + 8,
        frame: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        // Don't steal focus from the program being demonstrated.
        focusable: false,
        show: false,
        backgroundColor: '#1f2937',
        webPreferences: secureWebPreferences()
      })
      toolbarWindow.setAlwaysOnTop(true, 'screen-saver')
      // Keep the Stop button out of the recorded video (Windows 10 2004 and later).
      toolbarWindow.setContentProtection(true)
      toolbarWindow.on('closed', () => (toolbarWindow = null))
      loadScreen(toolbarWindow, 'toolbar')
      await new Promise<void>((resolve) => toolbarWindow?.once('ready-to-show', () => resolve()))
      toolbarWindow.showInactive()
    },
    toolbarScreenRect: () => (toolbarWindow ? toPhysical(toolbarWindow, toolbarWindow.getBounds()) : null),
    closeToolbar: () => {
      toolbarWindow?.destroy()
      toolbarWindow = null
    },
    mainMonitorScreenRect: () => evenCaptureRect(toPhysical(null, screen.getPrimaryDisplay().bounds)),
    microphone: async () => {
      const settings = readSettings()
      if (!settings.recordVoice) return null
      // The level meter must let go of the microphone before recording starts.
      levelMeter.stop()
      const list = await listMicrophones()
      if (!list.ok) return { problem: `"Record my voice" is on, but ${list.message.charAt(0).toLowerCase()}${list.message.slice(1)} Or turn "Record my voice" off.` }
      const chosen = list.microphones.find((m) => m.name === settings.microphone)
      if (!chosen) {
        return {
          problem: settings.microphone
            ? `The microphone "${settings.microphone}" was not found. Plug it in, or choose another microphone on the start screen, then click Start recording again.`
            : 'Choose a microphone on the start screen (under "Record my voice"), then click Start recording again.'
        }
      }
      return { name: chosen.name }
    }
  },
  (state: RecorderState) => {
    if (state.kind === 'finished') rememberFolder(state.folder)
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.recorderState, state)
  }
)

const levelMeter = new LevelMeter((level) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC.micLevel, level)
})

/** Runs a project action so the screen always gets an answer: never a silent hang. */
async function safely<T>(what: string, action: () => T | Promise<T>): Promise<T | { kind: 'error'; message: string }> {
  try {
    return await action()
  } catch (err) {
    log(`Unexpected problem while ${what}`, err)
    return {
      kind: 'error',
      message: `Something unexpected went wrong while ${what}. Try again. If it keeps happening, restart Demo Trainer.\n\nTechnical details were saved to: ${logFilePath()}`
    }
  }
}

function registerIpc(): void {
  ipcMain.handle(IPC.checkFfmpeg, () => findFfmpeg(true))
  ipcMain.handle(IPC.getRecorderState, () => recorder.getState())
  ipcMain.handle(IPC.startRecording, () => recorder.start())
  ipcMain.handle(IPC.stopRecording, () => recorder.stop())
  ipcMain.handle(IPC.resetRecorder, () => recorder.reset())
  ipcMain.handle(IPC.openLastProjectFolder, async () => {
    const folder = recorder.getLastFolder()
    if (folder) {
      const error = await shell.openPath(folder)
      if (error) log(`Could not open folder ${folder}: ${error}`)
    }
  })
  ipcMain.handle(IPC.pickProject, (_e, mode: 'current' | 'choose') =>
    safely('choosing a project folder', () => pickProject(mode === 'choose' ? 'choose' : 'current', mainWindow, recorder.getLastFolder()))
  )
  ipcMain.handle(IPC.makeQuickSteps, (_e, folder: string, replace: boolean) =>
    safely('making Quick steps', () => makeQuickSteps(folder, replace === true))
  )
  ipcMain.handle(IPC.loadSteps, (_e, folder: string) => safely('loading steps', () => loadSteps(folder)))
  ipcMain.handle(IPC.openProject, () => safely('opening the project', () => openProject(mainWindow)))
  ipcMain.handle(IPC.saveProject, (_e, folder: string, project: unknown) => safely('saving the steps', () => saveProject(folder, project)))
  ipcMain.on(IPC.setUnsavedChanges, (e, unsaved: unknown) => {
    if (mainWindow && e.sender === mainWindow.webContents) unsavedChanges = unsaved === true
  })
  ipcMain.handle(IPC.exportProject, (e, folder: string) =>
    safely('exporting', () =>
      exportProject(folder, (progress) => {
        if (!e.sender.isDestroyed()) e.sender.send(IPC.exportProgress, progress)
      })
    )
  )
  ipcMain.handle(IPC.playVoice, (_e, folder: string, stepId: unknown, narration: unknown) => {
    if (!ensureFolderIsKnown(folder) || typeof stepId !== 'string' || typeof narration !== 'string') {
      return { ok: false, message: 'Demo Trainer lost track of this project folder. Click Open project and choose it again.' }
    }
    return safely('making the voice', () => voiceForStep(folder, stepId, narration)).then((r) =>
      'kind' in r ? { ok: false, message: r.message } : r
    )
  })
  ipcMain.handle(IPC.playMyVoice, (_e, folder: string, start: unknown, end: unknown) => {
    if (!ensureFolderIsKnown(folder) || typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end)) {
      return { ok: false, message: 'Demo Trainer lost track of this project folder. Click Open project and choose it again.' }
    }
    return safely('playing your voice', () => myVoiceClip(folder, start, end)).then((r) => ('kind' in r ? { ok: false, message: r.message } : r))
  })
  ipcMain.handle(IPC.getVoiceSettings, () => {
    const s = readSettings()
    return { recordVoice: s.recordVoice, microphone: s.microphone }
  })
  ipcMain.handle(IPC.setVoiceSettings, (_e, value: unknown) => {
    const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
    const s = updateSettings({ recordVoice: v.recordVoice === true, microphone: typeof v.microphone === 'string' && v.microphone ? v.microphone : null })
    return { recordVoice: s.recordVoice, microphone: s.microphone }
  })
  ipcMain.handle(IPC.listMicrophones, () => listMicrophones())
  ipcMain.on(IPC.startMicMeter, (e, microphone: unknown) => {
    if (mainWindow && e.sender === mainWindow.webContents && typeof microphone === 'string' && recorder.getState().kind !== 'recording') {
      void levelMeter.start(microphone)
    }
  })
  ipcMain.on(IPC.stopMicMeter, () => levelMeter.stop())
  ipcMain.handle(IPC.getSpeechStatus, () => speechStatus())
  ipcMain.handle(IPC.chooseSpeechModel, () => chooseSpeechModel(mainWindow))
  ipcMain.handle(IPC.getAiSettings, () => aiSettingsForScreen())
  ipcMain.handle(IPC.setAiSettings, (_e, change: unknown) => changeAiSettings(change))
  ipcMain.handle(IPC.saveGeminiKey, (_e, key: unknown) => saveGeminiKey(key))
  ipcMain.handle(IPC.removeGeminiKey, () => removeGeminiKey())
  ipcMain.handle(IPC.openHelpPage, async () => {
    const url = HELP_PAGES['gemini-key']
    await shell.openExternal(url).catch((err: unknown) => log(`Could not open ${url}`, err))
  })
  ipcMain.handle(IPC.autoWrite, (_e, folder: string, replace: unknown, consent: unknown) =>
    safely('auto-writing the steps', () => autoWrite(folder, replace === true, consent === true))
  )
  ipcMain.handle(IPC.importGuide, () => safely('importing the guide', () => importGuide(mainWindow)))
  ipcMain.handle(IPC.tidyText, (_e, folder: string, project: unknown, consent: unknown) =>
    safely('tidying the text', () => tidyText(folder, project, consent === true))
  )
  ipcMain.handle(IPC.saveExportsZip, (_e, folder: string) => safely('saving the zip', () => saveExportsZip(folder, mainWindow)))
  ipcMain.handle(IPC.showSavedZip, () => {
    const zip = lastSavedZip()
    if (zip) shell.showItemInFolder(zip)
  })
  ipcMain.handle(IPC.openExport, async (_e, folder: string, requested: unknown) => {
    const what = EXPORT_FILES.find((f) => f === requested) ?? 'folder'
    const target = exportPath(folder, what)
    if (!target) return { ok: false, message: 'Demo Trainer lost track of this project folder. Click Open project and choose it again.' }
    const error = await shell.openPath(target)
    if (!error) return { ok: true }
    log(`Could not open ${target}: ${error}`)
    const kind = what.endsWith('.docx') ? 'Word' : what.endsWith('.pptx') ? 'PowerPoint' : 'video'
    return {
      ok: false,
      message:
        what === 'folder'
          ? 'The exports folder could not be opened. Click "Open the folder" at the top and open the exports folder yourself.'
          : `${what} could not be opened. Check that a program that opens ${kind} files is installed, or open the exports folder and double-click the file.`
    }
  })
  ipcMain.handle(IPC.openFolder, async (_e, folder: string) => {
    if (!ensureFolderIsKnown(folder)) return
    const error = await shell.openPath(folder)
    if (error) log(`Could not open folder ${folder}: ${error}`)
  })
}

registerAssetScheme()

process.on('uncaughtException', (err) => log('Uncaught error', err))
process.on('unhandledRejection', (err) => log('Unhandled promise rejection', err))

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      if (mainWindow.isVisible()) mainWindow.focus()
    }
  })
  void app.whenReady().then(() => {
    log(`Demo Trainer ${app.getVersion()} starting`)
    handleAssetProtocol()
    registerIpc()
    createMainWindow()
  })
  app.on('before-quit', () => {
    levelMeter.stop()
    recorder.shutdown()
  })
  app.on('window-all-closed', () => {
    // While recording, the main window is hidden on purpose: keep running.
    if (recorder.getState().kind !== 'recording' && recorder.getState().kind !== 'starting') app.quit()
  })
}
