import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type DemoTrainerApi, type ExportProgress, type MicLevel, type RecorderState } from '@shared/api'

const api: DemoTrainerApi = {
  checkFfmpeg: () => ipcRenderer.invoke(IPC.checkFfmpeg),
  getRecorderState: () => ipcRenderer.invoke(IPC.getRecorderState),
  startRecording: () => ipcRenderer.invoke(IPC.startRecording),
  stopRecording: () => ipcRenderer.invoke(IPC.stopRecording),
  resetRecorder: () => ipcRenderer.invoke(IPC.resetRecorder),
  openLastProjectFolder: () => ipcRenderer.invoke(IPC.openLastProjectFolder),
  pickProject: (mode) => ipcRenderer.invoke(IPC.pickProject, mode),
  makeQuickSteps: (folder, replace) => ipcRenderer.invoke(IPC.makeQuickSteps, folder, replace),
  loadSteps: (folder) => ipcRenderer.invoke(IPC.loadSteps, folder),
  openFolder: (folder) => ipcRenderer.invoke(IPC.openFolder, folder),
  openProject: () => ipcRenderer.invoke(IPC.openProject),
  saveProject: (folder, project) => ipcRenderer.invoke(IPC.saveProject, folder, project),
  setUnsavedChanges: (unsaved) => ipcRenderer.send(IPC.setUnsavedChanges, unsaved === true),
  exportProject: (folder) => ipcRenderer.invoke(IPC.exportProject, folder),
  onExportProgress: (callback) => {
    const listener = (_e: IpcRendererEvent, progress: ExportProgress): void => callback(progress)
    ipcRenderer.on(IPC.exportProgress, listener)
    return () => ipcRenderer.removeListener(IPC.exportProgress, listener)
  },
  openExport: (folder, what) => ipcRenderer.invoke(IPC.openExport, folder, what),
  playVoice: (folder, stepId, narration) => ipcRenderer.invoke(IPC.playVoice, folder, stepId, narration),
  playMyVoice: (folder, start, end) => ipcRenderer.invoke(IPC.playMyVoice, folder, start, end),
  getVoiceSettings: () => ipcRenderer.invoke(IPC.getVoiceSettings),
  setVoiceSettings: (settings) => ipcRenderer.invoke(IPC.setVoiceSettings, settings),
  listMicrophones: () => ipcRenderer.invoke(IPC.listMicrophones),
  startMicMeter: (microphone) => ipcRenderer.send(IPC.startMicMeter, microphone),
  stopMicMeter: () => ipcRenderer.send(IPC.stopMicMeter),
  onMicLevel: (callback) => {
    const listener = (_e: IpcRendererEvent, level: MicLevel): void => callback(level)
    ipcRenderer.on(IPC.micLevel, listener)
    return () => ipcRenderer.removeListener(IPC.micLevel, listener)
  },
  getSpeechStatus: () => ipcRenderer.invoke(IPC.getSpeechStatus),
  chooseSpeechModel: () => ipcRenderer.invoke(IPC.chooseSpeechModel),
  getAiSettings: () => ipcRenderer.invoke(IPC.getAiSettings),
  setAiSettings: (change) => ipcRenderer.invoke(IPC.setAiSettings, change),
  saveGeminiKey: (key) => ipcRenderer.invoke(IPC.saveGeminiKey, key),
  removeGeminiKey: () => ipcRenderer.invoke(IPC.removeGeminiKey),
  openHelpPage: (page) => ipcRenderer.invoke(IPC.openHelpPage, page),
  autoWrite: (folder, replace, consent) => ipcRenderer.invoke(IPC.autoWrite, folder, replace, consent),
  importGuide: () => ipcRenderer.invoke(IPC.importGuide),
  tidyText: (folder, project, consent) => ipcRenderer.invoke(IPC.tidyText, folder, project, consent),
  saveExportsZip: (folder) => ipcRenderer.invoke(IPC.saveExportsZip, folder),
  showSavedZip: () => ipcRenderer.invoke(IPC.showSavedZip),
  onRecorderState: (callback) => {
    const listener = (_e: IpcRendererEvent, state: RecorderState): void => callback(state)
    ipcRenderer.on(IPC.recorderState, listener)
    return () => ipcRenderer.removeListener(IPC.recorderState, listener)
  }
}

contextBridge.exposeInMainWorld('demoTrainer', api)
