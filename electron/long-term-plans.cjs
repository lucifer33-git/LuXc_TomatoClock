'use strict'

/**
 * 长期计划存储（运行在 Electron 主进程）
 *
 * 设计：
 * 1. 与每日计划分开，单独保存在 <userData>/data/plans/long-term.json；
 * 2. 一个文件保存全部长期计划，结构为 { version, items }，不影响现有按天文件；
 * 3. 字段：标题、开始 / 结束日期、目标描述、阶段里程碑、状态；
 * 4. 写入沿用「串行队列 + 临时文件重命名」的原子方式，避免并发编辑互相覆盖。
 */

const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const STATUSES = ['进行中', '已完成', '已放弃']
const MAX_PLANS = 200
const MAX_MILESTONES = 50
const MAX_TITLE_LENGTH = 120
const MAX_GOAL_LENGTH = 2000
const MAX_MILESTONE_LENGTH = 200

/** 是否是真实存在的日期键（排除 2026-02-31 这类非法日期） */
function isValidDateKey(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return false
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}` === value
}

function cleanText(value, maxLength) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLength)
}

function createId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`
}

/** 归一化单个里程碑；日期或描述为空时丢弃 */
function normalizeMilestone(raw, index) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const date = cleanText(source.date, 10)
  if (!isValidDateKey(date)) return null

  const description = cleanText(source.description ?? source.title, MAX_MILESTONE_LENGTH)
  if (!description) return null

  return {
    id:
      source.id !== undefined && source.id !== null && String(source.id)
        ? String(source.id).slice(0, 64)
        : `milestone-${Date.now().toString(36)}-${index}-${crypto.randomUUID().slice(0, 6)}`,
    date,
    description,
    done: Boolean(source.done)
  }
}

/** 归一化里程碑列表：按日期升序，同一天保留用户输入顺序 */
function normalizeMilestones(rawList) {
  const list = Array.isArray(rawList) ? rawList.slice(0, MAX_MILESTONES) : []
  return list
    .map((item, index) => normalizeMilestone(item, index))
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * 归一化一条长期计划。
 * strict 用于保存：标题为空或日期非法时直接报错；
 * 非 strict 用于读取：跳过损坏条目，保证旧数据 / 手改文件不会导致整个列表打不开。
 */
function normalizePlan(raw, index, { strict = false } = {}) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const now = new Date().toISOString()

  const title = cleanText(source.title, MAX_TITLE_LENGTH)
  if (!title) {
    if (strict) throw new Error('长期计划标题不能为空')
    return null
  }

  let startDate = cleanText(source.startDate, 10)
  if (!isValidDateKey(startDate)) {
    if (strict) throw new Error('开始日期格式不合法，应为 YYYY-MM-DD')
    startDate = null
  }

  let endDate = cleanText(source.endDate, 10)
  if (!isValidDateKey(endDate)) {
    if (strict) throw new Error('结束日期格式不合法，应为 YYYY-MM-DD')
    endDate = null
  }

  if (startDate && endDate && endDate < startDate) {
    if (strict) throw new Error('结束日期不能早于开始日期')
    endDate = startDate
  }
  if (!startDate && endDate) startDate = endDate
  if (startDate && !endDate) endDate = startDate
  if (!startDate || !endDate) return null

  const status = STATUSES.includes(source.status) ? source.status : '进行中'

  return {
    id:
      source.id !== undefined && source.id !== null && String(source.id)
        ? String(source.id).slice(0, 64)
        : createId(`long-${index}`),
    title,
    startDate,
    endDate,
    goal: cleanText(source.goal, MAX_GOAL_LENGTH),
    milestones: normalizeMilestones(source.milestones),
    status,
    createdAt:
      typeof source.createdAt === 'string' && source.createdAt
        ? source.createdAt
        : now,
    updatedAt:
      strict || typeof source.updatedAt !== 'string' || !source.updatedAt
        ? now
        : source.updatedAt
  }
}

/** 列表排序：进行中优先，其余按结束日期从近到远 */
function sortPlans(plans) {
  const weight = { 进行中: 0, 已完成: 1, 已放弃: 2 }
  return plans.sort((a, b) => {
    const diff = weight[a.status] - weight[b.status]
    if (diff) return diff
    if (a.status === '进行中') {
      if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate)
      return a.endDate.localeCompare(b.endDate)
    }
    return b.endDate.localeCompare(a.endDate)
  })
}

class LongTermPlanStore {
  constructor(baseDir) {
    this.plansDir = path.join(baseDir, 'plans')
    this.file = path.join(this.plansDir, 'long-term.json')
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

  async _readJson() {
    try {
      return JSON.parse(await fs.readFile(this.file, 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error('[long-term] 读取失败:', error.code || 'UNKNOWN')
      }
      return { version: 1, items: [] }
    }
  }

  async _writeJson(data) {
    const tempFile = `${this.file}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tempFile, JSON.stringify(data, null, 2), 'utf8')
    await fs.rename(tempFile, this.file)
  }

  /** 读取全部长期计划；损坏的单条会被跳过，不影响其它计划 */
  async list() {
    // 等待已排队的写入完成，避免刚保存后立即读取拿到旧文件
    await this.writeQueue.catch(() => {})
    const store = await this._readJson()
    const rawItems = Array.isArray(store.items) ? store.items.slice(0, MAX_PLANS) : []
    const plans = rawItems
      .map((item, index) => {
        try {
          return normalizePlan(item, index)
        } catch {
          return null
        }
      })
      .filter(Boolean)
    return sortPlans(plans)
  }

  /** 新建或更新一条长期计划；返回归一化后的完整对象 */
  save(payload) {
    return this._enqueue(async () => {
      const source = payload && typeof payload === 'object' ? payload : {}
      const store = await this._readJson()
      const items = Array.isArray(store.items) ? store.items.slice(0, MAX_PLANS) : []
      const index = source.id ? items.findIndex((item) => item.id === source.id) : -1
      const existing = index >= 0 ? items[index] : null

      const plan = normalizePlan(
        {
          ...(existing || {}),
          ...source,
          id: existing?.id || source.id,
          createdAt: existing?.createdAt || source.createdAt
        },
        items.length,
        { strict: true }
      )

      if (index >= 0) items[index] = plan
      else items.push(plan)
      await this._writeJson({ version: 1, items: items.slice(0, MAX_PLANS) })
      return plan
    })
  }

  /** 删除一条长期计划；保留空文件，避免与每日计划文件混淆 */
  remove(id) {
    return this._enqueue(async () => {
      const key = String(id || '')
      if (!key) throw new Error('缺少长期计划 id')
      const store = await this._readJson()
      const items = Array.isArray(store.items) ? store.items : []
      const next = items.filter((item) => item.id !== key)
      await this._writeJson({ version: 1, items: next })
      return { removed: items.length !== next.length }
    })
  }
}

module.exports = { LongTermPlanStore }
