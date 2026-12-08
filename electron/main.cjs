// INFINITE DREAMS — Windows desktop app (Electron).
// Serves the built site (dist/) from a private app:// address, so everything works offline.
const { app, BrowserWindow, Menu, protocol, net, ipcMain } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')

const DIST = path.join(__dirname, '..', 'dist')
const args = process.argv.slice(1)
const startFullscreen = args.includes('--fullscreen') || args.includes('--screensaver')

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
])

// sound may start without a click (the app is opened by the user anyway)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

if (!app.requestSingleInstanceLock()) {
  app.quit()
}

let win = null

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 800,
    minHeight: 520,
    backgroundColor: '#000000',
    title: 'INFINITE DREAMS',
    show: false,
    fullscreen: startFullscreen,
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // lower the load automatically when the window is minimized or hidden
      backgroundThrottling: true,
      spellcheck: false,
    },
  })
  win.once('ready-to-show', () => win.show())
  win.loadURL('app://dreams/index.html' + (args.includes('--screensaver') ? '?relax=1' : ''))
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.on('closed', () => {
    win = null
  })
}

app.whenReady().then(() => {
  // no menu bar: also frees Ctrl+W / Ctrl+R so Ctrl can be used to fly down
  Menu.setApplicationMenu(null)

  protocol.handle('app', (request) => {
    const url = new URL(request.url)
    let rel = decodeURIComponent(url.pathname)
    if (rel === '/' || rel === '') rel = '/index.html'
    const file = path.normalize(path.join(DIST, rel))
    if (!file.startsWith(DIST) || !fs.existsSync(file)) {
      return new Response('Not found', { status: 404 })
    }
    return net.fetch(pathToFileURL(file).toString())
  })

  ipcMain.on('dreams:quit', () => app.quit())
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
