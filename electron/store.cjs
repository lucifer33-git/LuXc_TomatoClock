'use strict'

/**
 * 本地记录存储（运行在 Electron 主进程）
 *
 * 存储设计：
 * 1. 按天分文件：<userData>/data/records/YYYY-MM-DD.json
 *    - 读取某一天只需加载一个小文件，数据量增长也不会拖慢查询；
 * 2. 汇总索引：<userData>/data/index.json
 *    - 保存每天的番茄数量与专注分钟数，近 7 天 / 总览 / 连续天数等查询直接读索引；
 * 3. 所有写操作进入串行队列，并通过「临时文件 + 重命名」保证原子写入，
 *    避免并发写或异常退出把已有记录写坏。
 */

const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** 校验日期键，防止构造出越界路径 */
function assertDateKey(dateKey) {
  if (typeof dateKey !== 'string' || !DATE_KEY_PATTERN.test(dateKey)) {
    throw new Error('日期格式不合法，应为 YYYY-MM-DD')
  }
}

/** Date -> 本地日期键 */
function toDateKey(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** 清理文本：统一换行、去首尾空白、限制长度 */
function sanitizeText(value, maxLength) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLength)
}

/** 清洗专注分钟数，限制在合理范围 */
function sanitizeMinutes(value) {
  const minutes = Math.round(Number(value))
  if (!Number.isFinite(minutes)) return 25
  return Math.min(480, Math.max(1, minutes))
}

/** 清洗完成时间，非法时回退为当前时间 */
function sanitizeTimestamp(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return new Date().toISOString()
  return date.toISOString()
}

class RecordStore {
  constructor(baseDir) {
    this.baseDir = baseDir
    this.recordsDir = path.join(baseDir, 'records')
    this.indexFile = path.join(baseDir, 'index.json')
    // 写操作串行队列，保证 day 文件与 index 文件的更新顺序一致
    this.writeQueue = Promise.resolve()
  }

  /** 初始化目录（幂等） */
  async init() {
    await fs.mkdir(this.recordsDir, { recursive: true })
  }

  /** 把任务追加到串行队列；前一个任务失败不会阻断后续任务 */
  _enqueue(task) {
    const result = this.writeQueue.then(task, task)
    this.writeQueue = result.catch(() => {})
    return result
  }

  _dayFile(dateKey) {
    return path.join(this.recordsDir, `${dateKey}.json`)
  }

  /** 读取 JSON，文件不存在时返回兜底值；文件损坏时记录日志并兜底，避免应用无法启动 */
  async _readJson(file, fallback) {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8'))
    } catch (error) {
      if (error.code === 'ENOENT') return fallback
      console.error(`[store] 读取失败 ${file}:`, error)
      return fallback
    }
  }

  /** 原子写入：先写临时文件，再重命名覆盖目标文件 */
  async _writeJson(file, data) {
    const tempFile = `${file}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tempFile, JSON.stringify(data, null, 2), 'utf8')
    await fs.rename(tempFile, file)
  }

  /** 读取索引，结构异常时回退为空索引 */
  async _readIndex() {
    const index = await this._readJson(this.indexFile, { version: 1, days: {} })
    if (!index || typeof index !== 'object' || typeof index.days !== 'object' || index.days === null) {
      return { version: 1, days: {} }
    }
    return index
  }

  /** 读取某天的记录文件 */
  async _readDay(dateKey) {
    assertDateKey(dateKey)
    const day = await this._readJson(this._dayFile(dateKey), { date: dateKey, records: [] })
    if (!Array.isArray(day.records)) day.records = []
    return { date: dateKey, records: day.records }
  }

  /** 根据某天的记录重新计算索引条目 */
  _applyIndex(index, dateKey, day) {
    if (!day.records.length) {
      delete index.days[dateKey]
      return
    }
    index.days[dateKey] = {
      count: day.records.length,
      focusMinutes: day.records.reduce((sum, item) => sum + sanitizeMinutes(item.focusMinutes), 0)
    }
  }

  /** 读取指定日期的记录（读操作无需排队） */
  getDay(dateKey) {
    return this._readDay(dateKey)
  }

  /** 列出所有有记录的日期，按日期倒序 */
  async listDays() {
    const index = await this._readIndex()
    return Object.entries(index.days)
      .map(([date, value]) => ({
        date,
        count: Number(value.count) || 0,
        focusMinutes: Number(value.focusMinutes) || 0
      }))
      .sort((a, b) => b.date.localeCompare(a.date))
  }

  /**
   * 统计汇总：
   * - today：今日番茄数与专注分钟
   * - totalCount / totalFocusMinutes：历史累计
   * - streak：从今天开始连续有记录的天数
   */
  async getSummary(today) {
    assertDateKey(today)
    const index = await this._readIndex()
    const entries = Object.entries(index.days)

    const totalCount = entries.reduce((sum, [, value]) => sum + (Number(value.count) || 0), 0)
    const totalFocusMinutes = entries.reduce(
      (sum, [, value]) => sum + (Number(value.focusMinutes) || 0),
      0
    )

    const todayData = index.days[today] || { count: 0, focusMinutes: 0 }

    // 连续天数：从今天往前逐日回溯，遇到没有记录的日期即停止
    let streak = 0
    const cursor = new Date(`${today}T00:00:00`)
    while (index.days[toDateKey(cursor)]) {
      streak += 1
      cursor.setDate(cursor.getDate() - 1)
    }

    return {
      today: {
        date: today,
        count: Number(todayData.count) || 0,
        focusMinutes: Number(todayData.focusMinutes) || 0
      },
      totalCount,
      totalFocusMinutes,
      streak,
      days: entries.length
    }
  }

  /**
   * 新增一条番茄记录
   * @param {{ date: string, focusMinutes: number, task?: string, note?: string, completedAt?: string }} payload
   */
  addRecord(payload = {}) {
    return this._enqueue(async () => {
      const dateKey = payload.date
      assertDateKey(dateKey)

      const day = await this._readDay(dateKey)
      const record = {
        id: crypto.randomUUID(),
        focusMinutes: sanitizeMinutes(payload.focusMinutes),
        task: sanitizeText(payload.task, 200),
        note: sanitizeText(payload.note, 1000),
        completedAt: sanitizeTimestamp(payload.completedAt)
      }

      day.records.push(record)
      // 按完成时间升序，界面展示更符合时间线
      day.records.sort((a, b) => String(a.completedAt).localeCompare(String(b.completedAt)))

      await this._writeJson(this._dayFile(dateKey), day)

      const index = await this._readIndex()
      this._applyIndex(index, dateKey, day)
      await this._writeJson(this.indexFile, index)

      return { record, day }
    })
  }

  /**
   * 更新记录的事项与备注（专注分钟与完成时间保持不变）
   * @param {{ date: string, id: string, patch: { task?: string, note?: string } }} payload
   */
  updateRecord(payload = {}) {
    return this._enqueue(async () => {
      const dateKey = payload.date
      assertDateKey(dateKey)
      const { id, patch = {} } = payload

      const day = await this._readDay(dateKey)
      const target = day.records.find((item) => item.id === id)
      if (!target) throw new Error('要修改的记录不存在')

      if (Object.prototype.hasOwnProperty.call(patch, 'task')) {
        target.task = sanitizeText(patch.task, 200)
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'note')) {
        target.note = sanitizeText(patch.note, 1000)
      }

      await this._writeJson(this._dayFile(dateKey), day)

      const index = await this._readIndex()
      this._applyIndex(index, dateKey, day)
      await this._writeJson(this.indexFile, index)

      return { record: target, day }
    })
  }

  /** 删除一条记录；当天记录清空后同时删除该日文件 */
  removeRecord(payload = {}) {
    return this._enqueue(async () => {
      const dateKey = payload.date
      assertDateKey(dateKey)
      const { id } = payload

      const day = await this._readDay(dateKey)
      const before = day.records.length
      day.records = day.records.filter((item) => item.id !== id)
      if (day.records.length === before) throw new Error('要删除的记录不存在')

      if (day.records.length) {
        await this._writeJson(this._dayFile(dateKey), day)
      } else {
        await fs.rm(this._dayFile(dateKey), { force: true })
      }

      const index = await this._readIndex()
      this._applyIndex(index, dateKey, day)
      await this._writeJson(this.indexFile, index)

      return { day }
    })
  }
}

module.exports = { RecordStore }
