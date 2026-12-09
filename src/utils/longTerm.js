/**
 * 长期计划前端工具
 * - 日期统一按本地时区处理，与每日计划 / 记录保持一致；
 * - 草稿归一化只负责补齐 id 与默认值，写入前的严格校验交给主进程；
 * - 进度统计供计划页、日志时间线与数据面板共用。
 */

import { formatMonthDayCn, parseDateKey, toDateKey, todayKey } from './date.js'

export const LONG_TERM_STATUSES = ['进行中', '已完成', '已放弃']

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export function isValidDateKey(value) {
  return typeof value === 'string' && DATE_PATTERN.test(value) && Boolean(parseDateKey(value))
}

/** 日期加减天数，返回 YYYY-MM-DD */
export function addDays(dateKey, days) {
  const date = parseDateKey(dateKey) || new Date()
  date.setDate(date.getDate() + days)
  return toDateKey(date)
}

export function createId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** 新建一个空里程碑；日期默认取计划开始日 */
export function createMilestone(date = todayKey()) {
  return { id: createId('milestone'), date, description: '', done: false }
}

/** 新建长期计划草稿（id 为空表示尚未保存） */
export function createLongTermDraft(date = todayKey()) {
  const startDate = isValidDateKey(date) ? date : todayKey()
  return {
    id: '',
    title: '',
    startDate,
    endDate: addDays(startDate, 60),
    goal: '',
    milestones: [],
    status: '进行中'
  }
}

/**
 * 归一化草稿 / AI 返回值：补齐 id、过滤空里程碑、保证结束日期不早于开始日期。
 * 这里不做“标题必填”等严格校验，方便预览阶段继续编辑。
 */
export function normalizeLongTermDraft(raw, date = todayKey()) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const base = createLongTermDraft(date)
  const startDate = isValidDateKey(source.startDate) ? source.startDate : base.startDate
  let endDate = isValidDateKey(source.endDate) ? source.endDate : base.endDate
  if (endDate < startDate) endDate = startDate

  const milestones = (Array.isArray(source.milestones) ? source.milestones : [])
    .map((item) => {
      if (!item || typeof item !== 'object' || !isValidDateKey(item.date)) return null
      const description = String(item.description ?? item.title ?? '').trim()
      if (!description) return null
      return {
        id: item.id ? String(item.id) : createId('milestone'),
        date: item.date,
        description: description.slice(0, 200),
        done: Boolean(item.done)
      }
    })
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date))

  return {
    id: source.id ? String(source.id) : '',
    title: String(source.title ?? '').trim().slice(0, 120),
    startDate,
    endDate,
    goal: String(source.goal ?? '').trim().slice(0, 2000),
    milestones,
    status: LONG_TERM_STATUSES.includes(source.status) ? source.status : '进行中'
  }
}

/** 保存前校验；返回空字符串表示通过 */
export function validateLongTermPlan(plan) {
  if (!plan) return '长期计划内容为空'
  if (!String(plan.title || '').trim()) return '请填写长期计划标题'
  if (!isValidDateKey(plan.startDate)) return '请选择有效的开始日期'
  if (!isValidDateKey(plan.endDate)) return '请选择有效的结束日期'
  if (plan.endDate < plan.startDate) return '结束日期不能早于开始日期'

  for (const milestone of plan.milestones || []) {
    if (!isValidDateKey(milestone.date)) return '请为每个里程碑填写有效日期'
    if (!String(milestone.description || '').trim()) return '请为每个里程碑填写描述'
    if (milestone.date < plan.startDate || milestone.date > plan.endDate) {
      return `里程碑「${milestone.description}」的日期需要在计划周期内`
    }
  }
  return ''
}

/** 单个计划的里程碑完成情况 */
export function milestoneStats(plan) {
  const milestones = Array.isArray(plan?.milestones) ? plan.milestones : []
  const total = milestones.length
  const done = milestones.filter((item) => item.done).length
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0 }
}

/**
 * 数据面板整体进度：优先统计进行中的计划；没有进行中计划时统计全部，
 * 避免全部完成后进度突然变成「—」。
 */
export function longTermOverview(plans) {
  const list = Array.isArray(plans) ? plans : []
  const active = list.filter((plan) => plan.status === '进行中')
  const scope = active.length ? active : list
  const total = scope.reduce((sum, plan) => sum + milestoneStats(plan).total, 0)
  const done = scope.reduce((sum, plan) => sum + milestoneStats(plan).done, 0)
  return {
    activeCount: active.length,
    totalCount: list.length,
    scopeCount: scope.length,
    total,
    done,
    percent: total ? Math.round((done / total) * 100) : 0
  }
}

/** 日志时间线展示范围：进行中 + 最近 30 天结束的计划 */
export function shouldShowOnTimeline(plan, today, recentDays = 30) {
  if (!plan) return false
  if (plan.status === '进行中') return true
  return plan.endDate >= addDays(today, -recentDays)
}

/** 计划周期文案 */
export function formatPlanRange(plan) {
  if (!plan?.startDate || !plan?.endDate) return ''
  return `${formatMonthDayCn(plan.startDate)} – ${formatMonthDayCn(plan.endDate)}`
}

/**
 * 目标描述分段：先按换行、句子与分号拆开，过长的句子再按逗号切成多段。
 * 只用于展示，不修改原始文本。
 */
export function formatGoalParagraphs(goal) {
  const text = String(goal ?? '').replace(/\r\n?/g, '\n').trim()
  if (!text) return []

  const paragraphs = []
  const pushLongSentence = (sentence) => {
    if (sentence.length <= 80) {
      paragraphs.push(sentence)
      return
    }
    // 长句按逗号 / 顿号切分，再按约 80 字合并成段
    const chunks = sentence.match(/[^，,、]+[，,、]?/g) || [sentence]
    let buffer = ''
    for (const chunk of chunks) {
      if (buffer && buffer.length + chunk.length > 80) {
        paragraphs.push(buffer.trim())
        buffer = ''
      }
      buffer += chunk
      while (buffer.length > 120) {
        paragraphs.push(buffer.slice(0, 120).trim())
        buffer = buffer.slice(120)
      }
    }
    if (buffer.trim()) paragraphs.push(buffer.trim())
  }

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    const sentences = line.match(/[^。；;！？!?]+[。；;！？!?]?/g) || [line]
    for (const rawSentence of sentences) {
      const sentence = rawSentence.trim()
      if (sentence) pushLongSentence(sentence)
    }
  }
  return paragraphs
}

/* ------------------------------ 每日计划关联 ------------------------------ */

/** 「长期计划 + 里程碑」编码成单个下拉值；没有计划时返回空字符串 */
export function encodeAssociation(planId, milestoneId) {
  const plan = String(planId || '')
  if (!plan) return ''
  const milestone = String(milestoneId || '')
  return milestone ? `${plan}::${milestone}` : plan
}

/** 下拉值解码为每日计划的两个可选字段 */
export function decodeAssociation(value) {
  const text = String(value || '')
  if (!text) return { longTermPlanId: '', longTermMilestoneId: '' }
  const index = text.indexOf('::')
  if (index < 0) return { longTermPlanId: text, longTermMilestoneId: '' }
  return {
    longTermPlanId: text.slice(0, index),
    longTermMilestoneId: text.slice(index + 2)
  }
}
