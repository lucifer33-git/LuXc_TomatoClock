'use strict'

/**
 * Electron 主进程
 * 负责：创建无边框窗口、系统通知、窗口控制、以及番茄日志的 IPC 读写。
 * 渲染进程开启 contextIsolation + sandbox，只能通过 preload 暴露的白名单接口访问本地文件。
 */

const { app, BrowserWindow, ipcMain, Notification, shell, dialog, protocol } = require('electron')
const path = require('node:path')
const { fileURLToPath } = require('node:url')
const { RecordStore } = require('./store.cjs')
const { PlanStore } = require('./plans.cjs')
const { LongTermPlanStore } = require('./long-term-plans.cjs')
const { AssetStore } = require('./assets.cjs')
const { AiService } = require('./ai.cjs')

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)
const devServerUrl = process.env.VITE_DEV_SERVER_URL || ''

// 自定义协议必须在 app ready 之前注册；standard + secure 让 <img> 能正常加载
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'tomato-asset',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }
])

let mainWindow = null
let store = null
let planStore = null
let longTermPlanStore = null
let assets = null
let ai = null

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

  // 数据目录：app.getPath('userData')/data（运行时动态获取，不在源码里写死路径）
  store = new RecordStore(path.join(app.getPath('userData'), 'data'))
  await store.init()

  // 计划单独放在 data/plans 下，与番茄记录解耦
  planStore = new PlanStore(path.join(app.getPath('userData'), 'data'))
  await planStore.init()

  // 长期计划与每日计划分开存储：data/plans/long-term.json
  longTermPlanStore = new LongTermPlanStore(path.join(app.getPath('userData'), 'data'))
  await longTermPlanStore.init()

  assets = new AssetStore(path.join(app.getPath('userData'), 'data', 'assets'))
  await assets.init()
  registerAssetProtocol()

  // 隐式 AI：只暴露主进程 IPC，key 不进入渲染层
  ai = new AiService(app.getPath('userData'))
  await ai.init()

  registerIpcHandlers()
  createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
}

/** 判断导航目标是否属于应用自身页面（开发服务器同源或打包后的 index.html） */
function isInternalUrl(targetUrl) {
  try {
    const target = new URL(targetUrl)
    if (isDev) {
      const dev = new URL(devServerUrl)
      return target.origin === dev.origin
    }
    if (target.protocol !== 'file:') return false
    const expected = path.resolve(__dirname, '..', 'dist', 'renderer', 'index.html')
    return path.resolve(fileURLToPath(target)) === expected
  } catch {
    return false
  }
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

  // 权限请求一律拒绝：本应用不需要摄像头、麦克风、通知权限等浏览器能力
  mainWindow.webContents.session.setPermissionRequestHandler(
    (_webContents, _permission, callback) => callback(false)
  )
  mainWindow.webContents.session.setPermissionCheckHandler(() => false)

  // 只允许在应用自身页面内导航；外部链接交给系统浏览器打开
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (isInternalUrl(targetUrl)) return
    event.preventDefault()
    if (/^https?:\/\//i.test(targetUrl)) shell.openExternal(targetUrl)
  })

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

/** 注册 tomato-asset 协议：只允许读取 assets 目录内的白名单图片 */
function registerAssetProtocol() {
  protocol.handle('tomato-asset', async (request) => {
    const result = await assets.read(request.url)
    if (!result) return new Response('Not Found', { status: 404 })
    return new Response(result.data, {
      headers: {
        'Content-Type': result.mime,
        'Cache-Control': 'no-store'
      }
    })
  })
}

/* ---------------------- 长期计划实际投入统计 ---------------------- */

/** "HH:mm" -> 分钟数；非法返回 null */
function minutesOfTime(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''))
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

/** 番茄开始的本地分钟数 */
function minutesOfRecord(record) {
  const date = new Date(record?.startedAt)
  if (Number.isNaN(date.getTime())) return null
  return date.getHours() * 60 + date.getMinutes()
}

/**
 * 汇总每日计划关联到长期计划 / 里程碑的实际番茄数。
 * 归属规则与数据面板一致：番茄开始时间落在哪个关联时间段，就计入该段；
 * 同一条番茄只计入一次，避免时间段重叠时重复统计。
 */
async function collectLongTermInvestment() {
  const [plans, dateKeys] = await Promise.all([
    longTermPlanStore.list(),
    planStore.listDays()
  ])
  if (!plans.length || !dateKeys.length) return {}

  const planIds = new Set(plans.map((plan) => plan.id))
  const result = {}

  for (const dateKey of dateKeys) {
    const [planDay, recordDay] = await Promise.all([
      planStore.getDay(dateKey),
      store.getDay(dateKey)
    ])

    const linked = planDay.items
      .map((item) => ({
        item,
        start: minutesOfTime(item.start),
        end: minutesOfTime(item.end)
      }))
      .filter(
        (entry) =>
          entry.start !== null && entry.end !== null && planIds.has(entry.item.longTermPlanId)
      )
      .sort((a, b) => a.start - b.start)

    if (!linked.length) continue

    const claimed = new Set()
    for (const entry of linked) {
      let count = 0
      for (const record of recordDay.records) {
        if (claimed.has(record.id)) continue
        const minute = minutesOfRecord(record)
        if (minute === null || minute < entry.start || minute >= entry.end) continue
        claimed.add(record.id)
        count += 1
      }
      if (!count) continue

      const planId = entry.item.longTermPlanId
      if (!result[planId]) result[planId] = { total: 0, milestones: {} }
      result[planId].total += count

      const milestoneId = entry.item.longTermMilestoneId
      if (milestoneId) {
        result[planId].milestones[milestoneId] =
          (result[planId].milestones[milestoneId] || 0) + count
      }
    }
  }

  return result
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
  ipcMain.handle('records:get-days', (_event, dateKeys) => {
    const keys = Array.isArray(dateKeys) ? dateKeys.slice(0, 90) : []
    return Promise.all(
      keys
        .filter((key) => typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key))
        .map((key) => store.getDay(key))
    )
  })
  ipcMain.handle('records:list-days', () => store.listDays())
  ipcMain.handle('records:get-summary', (_event, todayKey) => store.getSummary(todayKey))

  /** 所有番茄的 feat 汇总，供复习页构建知识点池 */
  ipcMain.handle('records:list-feats', async () => {
    const days = await store.listDays()
    const dayData = await Promise.all(days.map((day) => store.getDay(day.date)))
    return dayData.flatMap((day) =>
      day.records.flatMap((record) =>
        (record.feats || []).map((text) => ({
          text,
          date: day.date,
          recordId: record.id,
          summary: record.summary
        }))
      )
    )
  })

  ipcMain.handle('records:add', async (_event, payload) => {
    const result = await store.addRecord(payload)
    // 新增记录后，今日 AI 评估失效，下次进入数据面板会重新生成
    await ai.invalidateSummary(payload?.date)
    return result
  })

  ipcMain.handle('records:update', async (_event, payload) => {
    const result = await store.updateRecord(payload)
    await ai.invalidateRecord(payload?.date, payload?.id)
    return result
  })

  ipcMain.handle('records:remove', async (_event, payload) => {
    // 先取出记录，删除成功后清理 Markdown 中引用过的本地图片
    const day = await store.getDay(payload?.date)
    const target = day.records.find((item) => item.id === payload?.id)
    const result = await store.removeRecord(payload)
    if (target) await assets.removeByMarkdown(target.detailMarkdown)
    await ai.invalidateRecord(payload?.date, payload?.id)
    return result
  })

  /* ------------------------------ 每日计划 ------------------------------ */
  ipcMain.handle('plans:get-day', (_event, dateKey) => planStore.getDay(dateKey))
  ipcMain.handle('plans:get-days', (_event, dateKeys) => planStore.getDays(dateKeys))
  ipcMain.handle('plans:save-day', (_event, dateKey, items) => planStore.saveDay(dateKey, items))
  ipcMain.handle('plans:list-long-term', () => longTermPlanStore.list())
  ipcMain.handle('plans:save-long-term', (_event, payload) =>
    longTermPlanStore.save(payload || {})
  )
  ipcMain.handle('plans:remove-long-term', (_event, id) => longTermPlanStore.remove(id))
  ipcMain.handle('plans:long-term-investment', () => collectLongTermInvestment())

  /* ------------------------------ 隐式 AI ------------------------------ */
  // 统一包一层：AI 错误以 { ok:false, error } 返回，避免渲染层出现 Electron 前缀或未捕获异常
  const runAi = async (task) => {
    try {
      return { ok: true, data: await task() }
    } catch (error) {
      const message = String(error?.message || 'AI 请求失败').slice(0, 500)
      return { ok: false, error: { code: error?.code || 'UNKNOWN', message } }
    }
  }

  ipcMain.handle('ai:get-status', () => runAi(() => ai.getStatus()))
  ipcMain.handle('ai:get-config', () => runAi(() => ai.getConfigSummary()))
  ipcMain.handle('ai:save-config', (_event, payload) =>
    runAi(() => ai.saveConfig(payload || {}))
  )
  ipcMain.handle('ai:clear-config', () => runAi(() => ai.clearConfig()))
  ipcMain.handle('ai:test-connection', (_event, payload) =>
    runAi(() => ai.testConnection(payload || {}))
  )

  ipcMain.handle('ai:parse-plan', (_event, payload) =>
    runAi(() => ai.parsePlan(payload || {}))
  )

  ipcMain.handle('ai:analyze-record', (_event, payload) =>
    runAi(async () => {
      const date = payload?.date
      const id = payload?.id
      const day = await store.getDay(date)
      const record = day.records.find((item) => item.id === id)
      if (!record) {
        const error = new Error('记录不存在或已删除，无法复盘')
        error.code = 'NOT_FOUND'
        throw error
      }
      const planDay = await planStore.getDay(date)
      return ai.analyzeRecord({ date, record, planItems: planDay.items })
    })
  )

  ipcMain.handle('ai:get-analysis', (_event, payload) =>
    runAi(() => ai.getAnalysis(payload?.date, payload?.id))
  )

  ipcMain.handle('ai:daily-summary', (_event, payload) =>
    runAi(async () => {
      const date = payload?.date
      const [day, planDay, analyses] = await Promise.all([
        store.getDay(date),
        planStore.getDay(date),
        ai.getAnalyses(date)
      ])
      return ai.dailySummary({
        date,
        records: day.records,
        planItems: planDay.items,
        analyses
      })
    })
  )

  ipcMain.handle('ai:get-daily-summary', (_event, date) =>
    runAi(() => ai.getDailySummary(date))
  )

  ipcMain.handle('ai:generate-quiz', (_event, payload) =>
    runAi(() => ai.generateQuiz(payload || {}))
  )

  ipcMain.handle('ai:list-mistakes', () => runAi(() => ai.listMistakes()))
  ipcMain.handle('ai:add-mistake', (_event, payload) =>
    runAi(() => ai.addMistake(payload || {}))
  )
  ipcMain.handle('ai:update-mistake', (_event, payload) =>
    runAi(() => ai.updateMistake(payload || {}))
  )
  ipcMain.handle('ai:remove-mistake', (_event, id) => runAi(() => ai.removeMistake(id)))

  /* ------------------------------ 图片资源 ------------------------------ */
  ipcMain.handle('assets:save-image', (_event, data, ext) => assets.saveBuffer(data, ext))

  ipcMain.handle('assets:pick-image', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showOpenDialog(win, {
      title: '选择图片',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }]
    })
    if (result.canceled || !result.filePaths.length) return null
    return assets.importFile(result.filePaths[0])
  })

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
