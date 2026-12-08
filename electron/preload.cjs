// Exposes a tiny, safe API to the page (used for the "Quit" button in the desktop app).
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('dreamsDesktop', {
  isDesktop: true,
  quit: () => ipcRenderer.send('dreams:quit'),
})
