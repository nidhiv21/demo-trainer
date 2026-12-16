// The typed bridge between the screens (renderer) and the main process.
import type { ProjectFile } from './project'

export type FfmpegStatus =
  | { ok: true; source: 'bundled' | 'system'; path: string; version: string }
  | { ok: false; message: string }

export type RecorderState =
  | { kind: 'idle' }
  | { kind: 'starting' }
  | { kind: 'recording'; startedAtMs: number }
  | { kind: 'saving'; done: number; total: number }
  | { kind: 'finished'; folder: string; clickCount: number; duration: number }
  | { kind: 'error'; message: string }

/** What a project folder holds, before steps are made or loaded. */
export interface ProjectFolderInfo {
  folder: string
  /** Number of clicks in events.json, or null when there is no events.json. */
  clickCount: number | null
  /** True when the folder already has a project.json. */
  hasProject: boolean
}

export type PickProjectResult =
  | { kind: 'picked'; info: ProjectFolderInfo }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string }

export interface LoadedProject {
  folder: string
  /** Base URL for files in the project folder, e.g. "demo-project://3f9a.../". */
  assetBase: string
  project: ProjectFile
  /** Plain-language notes that don't stop loading (e.g. a missing screenshot). */
  warnings: string[]
  /** Ids of steps whose screenshot file is missing. */
  missingScreenshots: string[]
}

export type StepsResult =
  | { kind: 'loaded'; loaded: LoadedProject }
  | { kind: 'confirm-replace'; stepCount: number }
  | { kind: 'error'; message: string }

export type SaveResult = { kind: 'saved'; project: ProjectFile } | { kind: 'error'; message: string }

/** Open project: goes straight to the editor when the folder already has steps. */
export type OpenProjectResult =
  | { kind: 'loaded'; loaded: LoadedProject }
  | { kind: 'needs-steps'; info: ProjectFolderInfo }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string }

/** The files Export makes in the project's exports/ folder. */
export type ExportFileName = 'guide.docx' | 'slides.pptx' | 'training.mp4' | 'training.srt'

/** How far Export has got, for the progress bar. `fraction` is 0 to 1 within the stage. */
export interface ExportProgress {
  stage: 'documents' | 'voices' | 'video'
  fraction: number
}

export type PlayVoiceResult = { ok: true; wav: Uint8Array } | { ok: false; message: string }

export type ExportResult =
  | {
      kind: 'done'
      exportsFolder: string
      /** Files that were made. */
      made: ExportFileName[]
      /** Files that could not be made, in plain words (e.g. open in Word). */
      problems: string[]
      /** Notes that didn't stop the export (e.g. a missing screenshot). */
      warnings: string[]
    }
  | { kind: 'error'; message: string }

export interface DemoTrainerApi {
  checkFfmpeg(): Promise<FfmpegStatus>
  getRecorderState(): Promise<RecorderState>
  startRecording(): Promise<void>
  stopRecording(): Promise<void>
  /** Opens the folder of the project that was just recorded, in File Explorer. */
  openLastProjectFolder(): Promise<void>
  /** Back to the start screen after a finished recording or an error. */
  resetRecorder(): Promise<void>
  onRecorderState(callback: (state: RecorderState) => void): () => void
  /**
   * 'current': the project just recorded or last used (asks for a folder if there is none).
   * 'choose': always asks for a folder.
   */
  pickProject(mode: 'current' | 'choose'): Promise<PickProjectResult>
  /** Makes project.json with one empty step per click. Asks first (confirm-replace) if one exists. */
  makeQuickSteps(folder: string, replace: boolean): Promise<StepsResult>
  /** Reads project.json (for example one written by /process-demo). */
  loadSteps(folder: string): Promise<StepsResult>
  /** Opens a project folder in File Explorer. */
  openFolder(folder: string): Promise<void>
  /** Asks for a project folder and loads its steps (Open project). */
  openProject(): Promise<OpenProjectResult>
  /** Saves the edited steps to project.json. */
  saveProject(folder: string, project: ProjectFile): Promise<SaveResult>
  /** Tells the main window whether there are unsaved edits, so closing can warn. */
  setUnsavedChanges(unsaved: boolean): void
  /** Rebuilds everything in exports/ (Word guide, PowerPoint slides, video and subtitles) from the saved project.json. */
  exportProject(folder: string): Promise<ExportResult>
  onExportProgress(callback: (progress: ExportProgress) => void): () => void
  /** Opens an exported file (Word, PowerPoint, video player), or the exports folder in File Explorer. */
  openExport(folder: string, what: ExportFileName | 'folder'): Promise<{ ok: true } | { ok: false; message: string }>
  /** Makes the Windows voice for this text (if it changed) and returns the .wav to play. */
  playVoice(folder: string, stepId: string, narration: string): Promise<PlayVoiceResult>
}

export const IPC = {
  checkFfmpeg: 'ffmpeg:check',
  getRecorderState: 'recorder:get-state',
  startRecording: 'recorder:start',
  stopRecording: 'recorder:stop',
  resetRecorder: 'recorder:reset',
  recorderState: 'recorder:state',
  openLastProjectFolder: 'project:open-last-folder',
  pickProject: 'project:pick',
  makeQuickSteps: 'project:quick-steps',
  loadSteps: 'project:load-steps',
  openFolder: 'project:open-folder',
  openProject: 'project:open',
  saveProject: 'project:save',
  setUnsavedChanges: 'project:unsaved',
  exportProject: 'export:project',
  exportProgress: 'export:progress',
  openExport: 'export:open',
  playVoice: 'voice:play'
} as const
