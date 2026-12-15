// The typed bridge between the screens (renderer) and the main process.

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
}

export const IPC = {
  checkFfmpeg: 'ffmpeg:check',
  getRecorderState: 'recorder:get-state',
  startRecording: 'recorder:start',
  stopRecording: 'recorder:stop',
  resetRecorder: 'recorder:reset',
  recorderState: 'recorder:state',
  openLastProjectFolder: 'project:open-last-folder'
} as const
