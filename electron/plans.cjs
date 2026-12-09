'use strict'

/**
 * 计划存储（运行在 Electron 主进程）
 *
 * 设计：
 * 1. 每天一个文件：<userData>/data/plans/YYYY-MM-DD.json，与 records 完全分离；
 * 2. 每天的计划相互独立，没有模板、不会自动重复；某天没有安排时文件不存在；
 * 3. 每个时间段包含开始 / 结束时间、可选标题，以及手动指定的预计番茄数；
 *    plannedPomodoros 为 null 表示按当前 25 / 30 分钟档位自动估算；
 *    可选 longTermPlanId / longTermMilestoneId 表示该时间段关联的长期计划与里程碑；
 * 4. 写操作串行 + 临时文件重命名，避免快速连续编辑时互相覆盖。
 */

const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const MAX_TITLE_LENGTH = 120
const MAX_ITEMS_PER_DAY = 60
const MAX_DAYS_PER_QUERY = 90

function assertDateKey(dateKey) {
  if (typeof dateKey !== 'string' || !DATE_KEY_PATTERN.test(dateKey)) {
    throw new Error('日期格式不合法，应为 YYYY-MM-DD')
  }
}

/** "HH:mm" -> 分钟数；非法输入返回 null */
function timeToMinutes(value) {
  if (!TIME_PATTERN.test(String(value || ''))) return null
  const [hours, minutes] = String(value).split(':').map(Number)
  return hours * 60 + minutes
}

/** 预计番茄数：null / 空字符串表示自动；否则限制在 1 ~ 24 */
function sanitizePlannedPomodoros(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Math.round(Number(value))
  if (!Number.isFinite(number)) return null
  return Math.min(24, Math.max(1, number))
}

/** 关联长期计划 / 里程碑的可选 id；空值统一存空字符串，旧数据缺字段也能正常读取 */
function sanitizeRefId(value) {
  if (value === null || value === undefined) return ''
  return String(value).trim().slice(0, 64)
}

/** 归一化单个时间段；时间非法或结束不晚于开始时返回 null（丢弃该段） */
function normalizeItem(raw, index) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const start = String(source.start || '').trim()
  const end = String(source.end || '').trim()
  const startMinutes = timeToMinutes(start)
  const endMinutes = timeToMinutes(end)
  if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) return null

  const id =
    source.id !== undefined && source.id !== null && String(source.id)
      ? String(source.id).slice(0, 64)
      : `plan-${Date.now().toString(36)}-${index}-${crypto.randomUUID().slice(0, 8)}`

  const longTermPlanId = sanitizeRefId(source.longTermPlanId)

  return {
    id,
    start,
    end,
    title: String(source.title ?? '')
      .replace(/\r\n/g, '\n')
      .trim()
      .slice(0, MAX_TITLE_LENGTH),
    plannedPomodoros: sanitizePlannedPomodoros(source.plannedPomodoros),
    longTermPlanId,
    // 没有关联计划时，里程碑 id 也没有意义，一并清空
    longTermMilestoneId: longTermPlanId ? sanitizeRefId(source.longTermMilestoneId) : ''
  }
}

/** 归一化一天的列表：丢弃非法时间段，保留用户调整后的顺序 */
function normalizeItems(rawItems) {
  const list = Array.isArray(rawItems) ? rawItems : []
  return list
    .map((item, index) => normalizeItem(item, index))
    .filter(Boolean)
    .slice(0, MAX_ITEMS_PER_DAY)
}

class PlanStore {
  constructor(baseDir) {
    this.baseDir = baseDir
    this.plansDir = path.join(baseDir, 'plans')
    this.writeQueue = Promise.resolve()
  }

  async init() {
    await fs.mkdir(this.plansDir, { recursive: true })
  }

  _enqueue(task) {
    const result = this.writeQueue.then(task, task)
    this.writeQueue = result.catch(() => {})
    return result
  }

  _dayFile(dateKey) {
    return path.join(this.plansDir, `${dateKey}.json`)
  }

  async _readJson(file, fallback) {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8'))
    } catch (error) {
      if (error.code === 'ENOENT') return fallback
      console.error(`[plans] 读取失败 ${file}:`, error)
      return fallback
    }
  }

  async _writeJson(file, data) {
    const tempFile = `${file}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tempFile, JSON.stringify(data, null, 2), 'utf8')
    await fs.rename(tempFile, file)
  }

  /** 读取某天的计划；没有文件时返回空列表 */
  async getDay(dateKey) {
    assertDateKey(dateKey)
    const day = await this._readJson(this._dayFile(dateKey), { date: dateKey, items: [] })
    return { date: dateKey, items: normalizeItems(day.items) }
  }

  /** 批量读取（数据面板按周 / 趋势查询），非法日期直接忽略 */
  async getDays(dateKeys) {
    const keys = Array.isArray(dateKeys) ? dateKeys.slice(0, MAX_DAYS_PER_QUERY) : []
    const validKeys = keys.filter((key) => typeof key === 'string' && DATE_KEY_PATTERN.test(key))
    return Promise.all(validKeys.map((key) => this.getDay(key)))
  }

  /** 列出所有存在每日计划文件的日期，供长期计划投入统计遍历 */
  async listDays() {
    let entries
    try {
      entries = await fs.readdir(this.plansDir, { withFileTypes: true })
    } catch (error) {
      if (error.code === 'ENOENT') return []
      throw error
    }
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name.replace(/\.json$/i, ''))
      .filter((name) => DATE_KEY_PATTERN.test(name))
      .sort()
  }

  /**
   * 覆盖保存某天的计划；items 为空时删除该日文件。
   * 返回归一化后的结果，前端直接使用，避免本地与磁盘顺序不一致。
   */
  saveDay(dateKey, items) {
    return this._enqueue(async () => {
      assertDateKey(dateKey)
      const normalized = normalizeItems(items)

      if (!normalized.length) {
        await fs.rm(this._dayFile(dateKey), { force: true })
        return { date: dateKey, items: [] }
      }

      await this._writeJson(this._dayFile(dateKey), {
        version: 1,
        date: dateKey,
        items: normalized
      })
      return { date: dateKey, items: normalized }
    })
  }
}

module.exports = { PlanStore }
