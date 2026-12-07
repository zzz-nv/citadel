import path from 'path'
import { app, ipcMain, session, desktopCapturer, shell, Menu, clipboard, nativeTheme, type MenuItemConstructorOptions } from 'electron'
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

    // Setup screens link to Supabase and LiveKit. Opening those inside the app
    // would replace the window, so they go to the system browser.
    ipcMain.handle('open-external', async (_event, url: unknown) => {
      if (typeof url !== 'string') return false
      try {
        const parsed = new URL(url)
        if (parsed.protocol !== 'https:') return false
        console.log('[links] opening', parsed.toString())
        await shell.openExternal(parsed.toString())
        return true
      } catch (error) {
        console.error('[links] failed to open', error)
        return false
      }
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
          callback({
            video: source,
            // Chromium only grants audio if the page asked for it. Windows can
            // capture system audio (WASAPI loopback); other platforms cannot.
            ...(request.audioRequested && process.platform === 'win32'
              ? { audio: 'loopback' as const }
              : {})
          })
        })
        .catch(() => {
          callback(null)
        })
    })

     const mainWindow = createWindow('main', {
      width: 1120,
      height: 820,
      minWidth: 940,
      minHeight: 700,
      // Window background while the renderer has not painted yet, so a frame
      // during startup shows the app canvas instead of white.
      backgroundColor: '#0c0c10',
      // resources/ is shipped through extraResources, so the packaged app reads
      // the icon next to the executable rather than from the project folder.
      icon: app.isPackaged
        ? path.join(process.resourcesPath, 'icon.ico')
        : path.join(process.cwd(), 'resources', 'icon.ico'),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js')
      }
    })

    
    mainWindow.removeMenu();

    // Native window chrome follows the app theme, not Windows.
    ipcMain.on('set-native-theme', (_event, isLight: boolean) => {
      nativeTheme.themeSource = isLight ? 'light' : 'dark'
    })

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

    // No context menu exists in an Electron window by default, so right-click
    // could never copy a link. Offer the two useful actions on a link, plus
    // copy/paste on text fields.
    mainWindow.webContents.on('context-menu', (_event, params) => {
      const items: MenuItemConstructorOptions[] = []

      if (params.linkURL) {
        items.push(
          {
            label: 'Open in browser',
            click: () => {
              void shell.openExternal(params.linkURL).catch((error) =>
                console.error('[links] failed to open from menu', error)
              )
            }
          },
          {
            label: 'Copy link address',
            click: () => clipboard.writeText(params.linkURL)
          }
        )
      }

      if (params.isEditable) {
        if (items.length > 0) items.push({ type: 'separator' })
        items.push({ role: 'copy' }, { role: 'paste' }, { role: 'selectAll' })
      } else if (params.selectionText) {
        if (items.length > 0) items.push({ type: 'separator' })
        items.push({ role: 'copy' })
      }

      if (items.length === 0) return
      Menu.buildFromTemplate(items).popup({ window: mainWindow })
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
