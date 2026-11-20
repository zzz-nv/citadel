import path from 'path'
import { app, ipcMain, session, desktopCapturer, shell } from 'electron'
import serve from 'electron-serve'
import Store from 'electron-store'
import { createWindow } from './helpers'
import { clearManagementSession, registerManagementHandlers } from './management'



const isProd = process.env.NODE_ENV === 'production'

if (isProd) {
  serve({ directory: 'app' })
} else {
  const isSecondInstance = process.argv.some((arg) => arg.includes('temp-user-2'))
  const folderName = isSecondInstance ? 'temp-user-2' : 'temp-user-1'
  app.setPath('userData', path.join(process.cwd(), folderName))
}

// Initialize store after setting the userData path
const store = new Store()

/// Hardware Acceleration toggle
if (store.get('disableHardwareAcceleration', false)) {
  app.disableHardwareAcceleration()
}

// Allow UI sounds to play before the user interacts with the window.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

;(async () => {
  try {
    await app.whenReady()

    ipcMain.handle('get-hardware-acceleration', () => {
      return store.get('disableHardwareAcceleration', false)
    })

    ipcMain.handle('set-hardware-acceleration', (_, disabled: boolean) => {
      store.set('disableHardwareAcceleration', disabled)
    })

    ipcMain.handle('relaunch-app', () => {
      app.relaunch()
      app.exit(0)
    })

    // Setup wizard: Supabase Management API, in the main process only.
    registerManagementHandlers()

    ipcMain.handle('get-sources', async () => {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 0, height: 0 },
        fetchWindowIcons: true 
      })
      return sources.map((source) => ({
        id: source.id,
        name: source.name,
       
        icon: source.appIcon ? source.appIcon.toDataURL() : null
      }))
    })

    // Store the source selected by the user
    let selectedSourceId: string | null = null
    ipcMain.handle('select-source', (_event, sourceId: string) => {
      selectedSourceId = sourceId
    })

    // Enable screen sharing using the selected source
    session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
      desktopCapturer
        .getSources({ types: ['screen', 'window'] })
        .then((sources) => {
          // Find the source the user picked, fallback to the first screen
          const source =
            sources.find((s) => s.id === selectedSourceId) || sources[0]
          if (!source) {
            callback(null)
            return
          }
          callback({ video: source })
        })
        .catch(() => {
          callback(null)
        })
    })

     const mainWindow = createWindow('main', {
      width: 1000,
      height: 600,
      icon: path.join(process.cwd(), 'resources', 'icon.ico'),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js')
      }
    })

    
    mainWindow.removeMenu();

    // Any https link (Supabase, LiveKit) opens in the system browser instead
    // of replacing the app window. Same-window navigation away is blocked so a
    // stray link can never take over the app.
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url)
      return { action: 'deny' }
    })

    mainWindow.webContents.on('will-navigate', (event, url) => {
      try {
        const target = new URL(url)
        const current = new URL(mainWindow.webContents.getURL())
        if (target.origin !== current.origin) event.preventDefault()
      } catch {
        event.preventDefault()
      }
    })

     // Block all refresh shortcuts
    mainWindow.webContents.on('before-input-event', (event, input) => {
      
      if (
        (input.control && input.key.toLowerCase() === 'r') || 
        (input.meta && input.key.toLowerCase() === 'r') || 
        input.key === 'F5'
      ) {
        event.preventDefault();
      }
    });







    // Log if the React app crashes the window
    mainWindow.webContents.on('render-process-gone', (event, details) => {
      console.error('🔴 RENDERER CRASHED:', details)
    })

    if (isProd) {
      await mainWindow.loadURL('app://./')
      mainWindow.webContents.openDevTools();
    } else {
      const port = process.argv[2]
      console.log('🟢 Loading port:', port)
      await mainWindow.loadURL(`http://localhost:${port}/`)
      mainWindow.webContents.openDevTools()
    }
  } catch (error) {
    console.error('🔴 FATAL STARTUP ERROR:', error)
    app.quit()
  }
})()

app.on('window-all-closed', () => {
  clearManagementSession()
  app.quit()
})
