import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type DemoTrainerApi, type RecorderState } from '@shared/api'

const api: DemoTrainerApi = {
  checkFfmpeg: () => ipcRenderer.invoke(IPC.checkFfmpeg),
  getRecorderState: () => ipcRenderer.invoke(IPC.getRecorderState),
  startRecording: () => ipcRenderer.invoke(IPC.startRecording),
  stopRecording: () => ipcRenderer.invoke(IPC.stopRecording),
  resetRecorder: () => ipcRenderer.invoke(IPC.resetRecorder),
  openLastProjectFolder: () => ipcRenderer.invoke(IPC.openLastProjectFolder),
  onRecorderState: (callback) => {
    const listener = (_e: IpcRendererEvent, state: RecorderState): void => callback(state)
    ipcRenderer.on(IPC.recorderState, listener)
    return () => ipcRenderer.removeListener(IPC.recorderState, listener)
  }
}

contextBridge.exposeInMainWorld('demoTrainer', api)
