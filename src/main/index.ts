import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, shell } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { commandSchema } from '../shared/types'
import appIcon from '../shared/goonder.png?inline'
import { Goonder } from './app'

app.setName('Goonder')
const root = app.getPath('userData')
let window: BrowserWindow | undefined
let goonder: Goonder | undefined

function openWindow() {
  if (window) { window.focus(); return }
  window = new BrowserWindow({
    title: 'Goonder',
    width: 1320, height: 900, minWidth: 620, minHeight: 560,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#211b24' : '#f5eef1',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false,
    },
  })
  window.on('closed', () => { window = undefined })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', event => event.preventDefault())
  if (process.env.ELECTRON_RENDERER_URL) void window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

function checkSender(event: Electron.IpcMainInvokeEvent) {
  if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
    throw new Error('IPC is only available to the Goonder window.')
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => { if (app.isReady()) openWindow() })
  app.whenReady().then(() => {
    if (process.platform === 'darwin') app.dock?.setIcon(nativeImage.createFromDataURL(appIcon))
    mkdirSync(root, { recursive: true, mode: 0o700 })
    goonder = new Goonder(root, view => {
      window?.webContents.send('goonder:view', view)
    }, async (request, issue, signal) => {
      if (signal.aborted || !window) return undefined
      const options = request.options.filter(option => option.kind !== 'allow_always')
      const choice = await dialog.showMessageBox(window, {
        type: 'question', message: request.title, detail: 'Goose • issue #' + issue.number,
        buttons: ['Cancel', ...options.map(option => option.name)], defaultId: 0, cancelId: 0, signal,
      })
      return options[choice.response - 1]?.optionId
    })
    ipcMain.handle('goonder:snapshot', event => { checkSender(event); return goonder!.view() })
    ipcMain.handle('goonder:top-goose-history', (event, issueId: unknown) => {
      checkSender(event)
      if (typeof issueId !== 'string') throw new Error('An issue ID is required.')
      return goonder!.topGooseHistory(issueId)
    })
    ipcMain.handle('goonder:command', (event, input: unknown) => {
      checkSender(event)
      return goonder!.command(commandSchema.parse(input))
    })
    ipcMain.handle('goonder:open', (event, url: string) => {
      checkSender(event)
      const link = new URL(url)
      if (link.protocol !== 'https:' && link.protocol !== 'http:') throw new Error('Only web links can be opened.')
      return shell.openExternal(link.href)
    })
    openWindow()
    goonder.start()
  }).catch(error => {
    dialog.showErrorBox('Goonder could not start', String(error))
    app.quit()
  })
}
app.on('activate', openWindow)
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
let stopped = false
app.on('before-quit', event => {
  if (stopped || !goonder) return
  event.preventDefault()
  void goonder.stop().finally(() => { stopped = true; app.quit() })
})
