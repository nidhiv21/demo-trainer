import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type DemoTrainerApi, type RecorderState } from '@shared/api'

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
  exportDocuments: (folder) => ipcRenderer.invoke(IPC.exportDocuments, folder),
  openExport: (folder, what) => ipcRenderer.invoke(IPC.openExport, folder, what),
  onRecorderState: (callback) => {
    const listener = (_e: IpcRendererEvent, state: RecorderState): void => callback(state)
    ipcRenderer.on(IPC.recorderState, listener)
    return () => ipcRenderer.removeListener(IPC.recorderState, listener)
  }
}

contextBridge.exposeInMainWorld('demoTrainer', api)
