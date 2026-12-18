// The typed bridge between the screens (renderer) and the main process.
import type { AiProvider } from './autoWrite'
import type { Microphone } from './microphone'
import type { ProjectFile } from './project'

export type FfmpegStatus =
  | { ok: true; source: 'bundled' | 'system'; path: string; version: string }
  | { ok: false; message: string }

export type RecorderState =
  | { kind: 'idle' }
  | { kind: 'starting' }
  | { kind: 'recording'; startedAtMs: number }
  | { kind: 'saving'; done: number; total: number; /** What is happening now, in plain words. */ message?: string }
  | {
      kind: 'finished'
      folder: string
      clickCount: number
      duration: number
      /** True when your voice was recorded (my_voice.wav). */
      voiceRecorded: boolean
      /** Things to know that didn't stop the recording (e.g. speech-to-text was off). */
      notes: string[]
    }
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
  /** True when the folder has your recorded voice (my_voice.wav). */
  hasMyVoice: boolean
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

/** This PC's voice recording choices (kept in the app's data folder, not the project). */
export interface VoiceSettings {
  recordVoice: boolean
  /** The microphone's Windows name, or null when none is chosen yet. */
  microphone: string | null
}

export type MicListResult = { ok: true; microphones: Microphone[] } | { ok: false; message: string }

/** What the level meter reports. `meter` is 0 (silent) to 1 (very loud). */
export type MicLevel = { kind: 'level'; meter: number } | { kind: 'silent'; message: string } | { kind: 'error'; message: string }

export type SpeechStatus =
  | { ready: true; model: string; source: 'bundled' | 'chosen' }
  | { ready: false; message: string; /** True when choosing a model file would fix it. */ canChoose: boolean }

/** Auto-write's settings as the screens see them. The Gemini key itself never leaves the main process. */
export interface AiSettings {
  provider: AiProvider
  geminiModel: string
  /** True when a Gemini key is saved (encrypted) on this PC. */
  hasGeminiKey: boolean
  /** False when Windows can't encrypt the key, so it can't be saved. */
  canSaveKey: boolean
}

export type AiSettingsChange = Pick<AiSettings, 'provider' | 'geminiModel'>

export type SimpleResult = { ok: true } | { ok: false; message: string }

/** Web pages the app may open in the browser (fixed addresses only). */
export type HelpPage = 'gemini-key'

export type AutoWriteResult =
  | {
      kind: 'loaded'
      loaded: LoadedProject
      /** Set when the AI could not be used and Quick steps were made instead: what went wrong, in plain words. */
      fallback?: string
      /** Which AI wrote the steps (when it worked). */
      writtenBy?: string
    }
  | { kind: 'confirm-replace'; stepCount: number }
  /** Gemini only: ask before anything is sent online. */
  | { kind: 'needs-consent'; screenshots: number; hasTranscript: boolean; model: string }
  | { kind: 'error'; message: string }

/** Import Word/PPT: a new project made from a guide, plus notes about anything left out. */
export type ImportResult =
  | { kind: 'loaded'; loaded: LoadedProject; notes: string[] }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string }

/** Tidy the text with AI: new text for the editor (not saved yet). */
export type TidyResult =
  | { kind: 'tidied'; project: ProjectFile; writtenBy: string }
  /** Ask before anything is sent online. */
  | { kind: 'needs-consent'; screenshots: number; model: string }
  | { kind: 'error'; message: string }

export type SaveZipResult = { kind: 'saved'; file: string } | { kind: 'cancelled' } | { kind: 'error'; message: string }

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
  /** Returns the part of your recorded voice (my_voice.wav) between two times, to play. */
  playMyVoice(folder: string, start: number, end: number): Promise<PlayVoiceResult>
  getVoiceSettings(): Promise<VoiceSettings>
  setVoiceSettings(settings: VoiceSettings): Promise<VoiceSettings>
  listMicrophones(): Promise<MicListResult>
  /** Starts the level meter on one microphone; readings arrive through onMicLevel. */
  startMicMeter(microphone: string): void
  stopMicMeter(): void
  onMicLevel(callback: (level: MicLevel) => void): () => void
  getSpeechStatus(): Promise<SpeechStatus>
  chooseSpeechModel(): Promise<SpeechStatus | { cancelled: true }>
  getAiSettings(): Promise<AiSettings>
  setAiSettings(change: AiSettingsChange): Promise<AiSettings>
  /** Encrypts and saves the user's own Gemini key on this PC (never in a project folder). */
  saveGeminiKey(key: string): Promise<SimpleResult>
  removeGeminiKey(): Promise<AiSettings>
  openHelpPage(page: HelpPage): Promise<void>
  /**
   * Auto-write: the AI turns the clicks into written steps. Asks first when steps exist
   * (confirm-replace) and, for Gemini, before sending anything (needs-consent).
   * Falls back to Quick steps when the AI can't be used.
   */
  autoWrite(folder: string, replace: boolean, consent: boolean): Promise<AutoWriteResult>
  /** Import Word/PPT: asks for a .docx or .pptx and turns it into a new project folder. */
  importGuide(): Promise<ImportResult>
  /**
   * Gemini rewrites an imported project's titles, instructions and voice text.
   * Asks first (needs-consent). Returns the new project for the editor; nothing is saved.
   */
  tidyText(folder: string, project: ProjectFile, consent: boolean): Promise<TidyResult>
  /** Packs training.mp4, guide.docx and slides.pptx into one zip (asks where to save it). */
  saveExportsZip(folder: string): Promise<SaveZipResult>
  /** Shows the zip that was just saved, in File Explorer. */
  showSavedZip(): Promise<void>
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
  playVoice: 'voice:play',
  playMyVoice: 'voice:play-mine',
  getVoiceSettings: 'settings:voice-get',
  setVoiceSettings: 'settings:voice-set',
  listMicrophones: 'mic:list',
  startMicMeter: 'mic:meter-start',
  stopMicMeter: 'mic:meter-stop',
  micLevel: 'mic:level',
  getSpeechStatus: 'speech:status',
  chooseSpeechModel: 'speech:choose-model',
  getAiSettings: 'ai:settings-get',
  setAiSettings: 'ai:settings-set',
  saveGeminiKey: 'ai:gemini-key-save',
  removeGeminiKey: 'ai:gemini-key-remove',
  openHelpPage: 'app:open-help-page',
  autoWrite: 'project:auto-write',
  importGuide: 'project:import-guide',
  tidyText: 'project:tidy-text',
  saveExportsZip: 'export:save-zip',
  showSavedZip: 'export:show-zip'
} as const
