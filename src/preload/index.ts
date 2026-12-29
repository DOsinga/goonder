import { contextBridge, ipcRenderer } from 'electron'
import type { Api, View } from '../shared/types'

const api: Api = {
  snapshot: () => ipcRenderer.invoke('goonder:snapshot'),
  topGooseHistory: issueId => ipcRenderer.invoke('goonder:top-goose-history', issueId),
  command: command => ipcRenderer.invoke('goonder:command', command),
  subscribe: listener => {
    const update = (_: Electron.IpcRendererEvent, view: View) => listener(view)
    ipcRenderer.on('goonder:view', update)
    return () => ipcRenderer.removeListener('goonder:view', update)
  },
  open: url => ipcRenderer.invoke('goonder:open', url),
}
contextBridge.exposeInMainWorld('goonder', api)
