import path from 'path'
import { app, ipcMain } from 'electron'
import serve from 'electron-serve'
import { createWindow } from './helpers'

const isProd = process.env.NODE_ENV === 'production'

if (isProd) {
  serve({ directory: 'app' })
} else {
  app.setPath('userData', `${app.getPath('userData')} (development)`)
}

// Fix for Windows 11 silent GPU crashes
app.disableHardwareAcceleration()

;(async () => {
  try {
    await app.whenReady()

    const mainWindow = createWindow('main', {
      width: 1000,
      height: 600,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js')
      }
    })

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
    process.stdin.resume() // Keeps terminal open so you can read the error
  }
})()

app.on('window-all-closed', () => {
  app.quit()
})
