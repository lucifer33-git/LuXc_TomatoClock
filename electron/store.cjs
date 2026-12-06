'use strict'

/**
 * 本地记录存储（运行在 Electron 主进程）
 *
 * 存储设计：
 * 1. 按天分文件：<userData>/data/records/YYYY-MM-DD.json
 *    - 读取某一天只需加载一个小文件，数据量增长也不会拖慢查询；
 *    - 数据层不限制天数，所有历史日期都会保留；
 * 2. 汇总索引：<userData>/data/index.json
 *    - 保存每天的番茄数量与专注分钟数，日历着色、累计统计和连续天数直接读索引；
 * 3. 旧数据兼容：
 *    - 旧版字段 task / note / focusMinutes / completedAt 会在读取时自动归一化，
 *      分别映射为 summary / detailMarkdown / durationMinutes / endedAt；
 *    - 缺失的 id、开始时间、feat 列表等字段都会安全兜底，不会导致读取报错；
 * 4. 所有写操作进入串行队列，并通过「临时文件 + 重命名」保证原子写入。
 */

const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MAX_FEATS = 50
const MAX_FEAT_LENGTH = 200
const MAX_DETAIL_LENGTH = 20000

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

/** 清理单行文本：统一换行、去首尾空白、限制长度 */
function sanitizeText(value, maxLength) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLength)
}

/** Markdown 详情：保留换行与缩进，只统一换行符并限制长度 */
function sanitizeMarkdown(value) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .slice(0, MAX_DETAIL_LENGTH)
}

/** feat 列表：兼容数组与「每行一条」的字符串输入 */
function sanitizeFeats(value) {
  const list = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/\r?\n/)
      : []

  return list
    .map((item) => sanitizeText(item, MAX_FEAT_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_FEATS)
}

/** 清洗时长（分钟），限制在合理范围 */
function sanitizeMinutes(value) {
  const minutes = Math.round(Number(value))
  if (!Number.isFinite(minutes)) return 25
  return Math.min(480, Math.max(1, minutes))
}

/** 清洗时间戳，非法时回退为当前时间 */
function sanitizeTimestamp(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return new Date().toISOString()
  return date.toISOString()
}

/**
 * 把任意历史版本的记录归一化为统一结构：
 * { id, date, startedAt, endedAt, durationMinutes, summary, feats, detailMarkdown }
 *
 * @param {object} raw 原始记录
 * @param {string} dateKey 记录所属日期（以所在日文件为准）
 * @param {number} index 在日文件中的序号，用于给没有 id 的旧记录生成稳定 id
 */
function normalizeRecord(raw, dateKey, index) {
  const source = raw && typeof raw === 'object' ? raw : {}

  // 结束时间：新字段 endedAt，旧字段 completedAt
  const endedAt = sanitizeTimestamp(source.endedAt ?? source.completedAt)
  // 时长：新字段 durationMinutes，旧字段 focusMinutes
  const durationMinutes = sanitizeMinutes(source.durationMinutes ?? source.focusMinutes)

  // 开始时间缺失时，用结束时间减去时长推算，保证时间线完整
  let startedAt
  const parsedStart = new Date(source.startedAt)
  if (source.startedAt && !Number.isNaN(parsedStart.getTime())) {
    startedAt = parsedStart.toISOString()
  } else {
    startedAt = new Date(new Date(endedAt).getTime() - durationMinutes * 60 * 1000).toISOString()
  }

  // 旧记录可能没有 id，用「日期 + 序号」生成稳定 id，编辑/删除时不会变化
  const id =
    source.id !== undefined && source.id !== null && String(source.id)
      ? String(source.id)
      : `legacy-${dateKey}-${index}`

  return {
    id,
    date: dateKey,
    startedAt,
    endedAt,
    durationMinutes,
    // 简介：新字段 summary，旧字段 task
    summary: sanitizeText(source.summary ?? source.task, 200),
    feats: sanitizeFeats(source.feats),
    // Markdown 详情：新字段 detailMarkdown，旧字段 detail / note
    detailMarkdown: sanitizeMarkdown(source.detailMarkdown ?? source.detail ?? source.note)
  }
}

class RecordStore {
  constructor(baseDir) {
    this.baseDir = baseDir
    this.recordsDir = path.join(baseDir, 'records')
    this.indexFile = path.join(baseDir, 'index.json')
    // 写操作串行队列，保证 day 文件与 index 文件的更新顺序一致
    this.writeQueue = Promise.resolve()
  }

  /** 初始化目录（幂等），并自修复缺失的索引条目 */
  async init() {
    await fs.mkdir(this.recordsDir, { recursive: true })
    await this._rebuildMissingIndexEntries()
  }

  /**
   * 索引自修复：
   * 如果用户拷贝了旧的 records/*.json、或 index.json 丢失，
   * 启动时扫描缺失索引的日文件并补录，确保全部历史记录都能在日历中看到。
   */
  async _rebuildMissingIndexEntries() {
    const files = await fs.readdir(this.recordsDir).catch(() => [])
    const index = await this._readIndex()
    let changed = false

    for (const file of files) {
      if (!file.endsWith('.json')) continue
      const dateKey = file.slice(0, -5)
      if (!DATE_KEY_PATTERN.test(dateKey) || index.days[dateKey]) continue

      const day = await this._readDay(dateKey)
      if (!day.records.length) continue

      this._applyIndex(index, dateKey, day)
      changed = true
    }

    if (changed) await this._writeJson(this.indexFile, index)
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

  /**
   * 读取某天的记录文件
   * 返回前统一归一化旧字段，并按结束时间升序排列，方便时间线展示。
   */
  async _readDay(dateKey) {
    assertDateKey(dateKey)
    const day = await this._readJson(this._dayFile(dateKey), { date: dateKey, records: [] })
    const rawRecords = Array.isArray(day.records) ? day.records : []

    const records = rawRecords
      .map((item, index) => normalizeRecord(item, dateKey, index))
      .sort((a, b) => a.endedAt.localeCompare(b.endedAt))

    return { date: dateKey, records }
  }

  /** 根据某天的记录重新计算索引条目 */
  _applyIndex(index, dateKey, day) {
    if (!day.records.length) {
      delete index.days[dateKey]
      return
    }
    index.days[dateKey] = {
      count: day.records.length,
      focusMinutes: day.records.reduce((sum, item) => sum + sanitizeMinutes(item.durationMinutes), 0)
    }
  }

  /** 读取指定日期的记录（读操作无需排队） */
  getDay(dateKey) {
    return this._readDay(dateKey)
  }

  /**
   * 列出所有有记录的日期（全量历史，不按周截断）
   * 日历着色只依赖这个索引，日期越多也不会明显变慢。
   */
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
   * - totalCount / totalFocusMinutes：全量历史累计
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
   * 支持新字段，也兼容旧调用方传入 task / note / focusMinutes / completedAt。
   *
   * @param {{
   *   date: string,
   *   startedAt?: string,
   *   endedAt?: string,
   *   completedAt?: string,
   *   durationMinutes?: number,
   *   focusMinutes?: number,
   *   summary?: string,
   *   task?: string,
   *   feats?: string[] | string,
   *   detailMarkdown?: string,
   *   note?: string
   * }} payload
   */
  addRecord(payload = {}) {
    return this._enqueue(async () => {
      const dateKey = payload.date
      assertDateKey(dateKey)

      const day = await this._readDay(dateKey)
      const record = normalizeRecord(
        {
          id: crypto.randomUUID(),
          startedAt: payload.startedAt,
          endedAt: payload.endedAt ?? payload.completedAt,
          durationMinutes: payload.durationMinutes ?? payload.focusMinutes,
          summary: payload.summary ?? payload.task,
          feats: payload.feats,
          detailMarkdown: payload.detailMarkdown ?? payload.detail ?? payload.note
        },
        dateKey,
        day.records.length
      )

      day.records.push(record)
      // 按完成时间升序，界面展示更符合时间线
      day.records.sort((a, b) => a.endedAt.localeCompare(b.endedAt))

      await this._writeJson(this._dayFile(dateKey), day)

      const index = await this._readIndex()
      this._applyIndex(index, dateKey, day)
      await this._writeJson(this.indexFile, index)

      return { record, day }
    })
  }

  /**
   * 更新记录的简介、feat 列表与 Markdown 详情
   * 时长与起止时间保持不变，避免误改历史时间线。
   *
   * @param {{ date: string, id: string, patch: { summary?: string, feats?: string[], detailMarkdown?: string } }} payload
   */
  updateRecord(payload = {}) {
    return this._enqueue(async () => {
      const dateKey = payload.date
      assertDateKey(dateKey)
      const { id, patch = {} } = payload

      const day = await this._readDay(dateKey)
      const target = day.records.find((item) => item.id === id)
      if (!target) throw new Error('要修改的记录不存在')

      if (Object.prototype.hasOwnProperty.call(patch, 'summary')) {
        target.summary = sanitizeText(patch.summary, 200)
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'feats')) {
        target.feats = sanitizeFeats(patch.feats)
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'detailMarkdown')) {
        target.detailMarkdown = sanitizeMarkdown(patch.detailMarkdown)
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
