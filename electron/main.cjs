'use strict'

/**
 * Electron 主进程
 * 负责：创建无边框窗口、系统通知、窗口控制、以及番茄日志的 IPC 读写。
 * 渲染进程开启 contextIsolation + sandbox，只能通过 preload 暴露的白名单接口访问本地文件。
 */

const { app, BrowserWindow, ipcMain, Notification, shell, dialog } = require('electron')
const path = require('node:path')
const { RecordStore } = require('./store.cjs')

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)
const devServerUrl = process.env.VITE_DEV_SERVER_URL || ''

let mainWindow = null
let store = null

/* -------------------------------------------------------------------------- */
/* 单实例：重复启动时聚焦已有窗口                                              */
/* -------------------------------------------------------------------------- */
const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })

  app
    .whenReady()
    .then(bootstrap)
    .catch((error) => {
      console.error('[main] 启动失败:', error)
      dialog.showErrorBox('番茄钟启动失败', String(error?.message || error))
      app.quit()
    })
}

/** 启动流程：准备存储 → 注册 IPC → 创建窗口 */
async function bootstrap() {
  // Windows 通知与任务栏分组需要固定的 AppUserModelId
  app.setAppUserModelId('com.luxc.tomatoclock')

  // 数据目录：%APPDATA%/番茄钟/data（开发与打包后保持一致）
  store = new RecordStore(path.join(app.getPath('userData'), 'data'))
  await store.init()

  registerIpcHandlers()
  createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
}

/** 创建主窗口 */
function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1060,
    height: 720,
    minWidth: 940,
    minHeight: 640,
    show: false,
    frame: false,
    backgroundColor: '#E05B4F',
    title: '番茄钟',
    icon: path.join(__dirname, '..', 'resources', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // 窗口最小化时也保持计时器走时，保证结束提醒及时
      backgroundThrottling: false
    }
  })

  // 隐藏默认菜单，避免误触刷新等快捷键
  mainWindow.setMenu(null)

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized', true)
  })
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized', false)
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // 所有外部链接交给系统浏览器打开，不在应用内打开新窗口
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  if (isDev) {
    mainWindow.loadURL(devServerUrl)
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'renderer', 'index.html'))
  }
}

/** 注册渲染进程可调用的 IPC 接口 */
function registerIpcHandlers() {
  /* ------------------------------ 窗口控制 ------------------------------ */
  ipcMain.handle('window:minimize', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })

  ipcMain.handle('window:toggle-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })

  ipcMain.handle('window:close', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })

  /* --------------------------- 番茄日志读写 ---------------------------- */
  ipcMain.handle('records:get-day', (_event, dateKey) => store.getDay(dateKey))
  ipcMain.handle('records:list-days', () => store.listDays())
  ipcMain.handle('records:get-summary', (_event, todayKey) => store.getSummary(todayKey))
  ipcMain.handle('records:add', (_event, payload) => store.addRecord(payload))
  ipcMain.handle('records:update', (_event, payload) => store.updateRecord(payload))
  ipcMain.handle('records:remove', (_event, payload) => store.removeRecord(payload))

  /* ----------------------------- 系统通知 ------------------------------ */
  ipcMain.handle('app:notify', (_event, payload = {}) => {
    if (!Notification.isSupported()) return false
    const title = String(payload.title || '番茄钟').slice(0, 80)
    const body = String(payload.body || '').slice(0, 240)
    new Notification({ title, body }).show()
    return true
  })
}

/* ----------------------------- 生命周期 ------------------------------ */
app.on('window-all-closed', () => {
  // Windows 上关闭窗口即退出应用
  app.quit()
})
