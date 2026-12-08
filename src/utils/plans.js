/**
 * 计划页 / 数据面板共用的计算工具
 * - 所有时间都按本地时区解析，与日期键保持一致；
 * - 预计番茄数：手动值优先，否则按当前专注档位向上取整；
 * - 实际番茄归属：以番茄开始时间落在哪个时间段为准，避免跨段重复计数。
 */

import { formatMonthDayCn, parseDateKey, toDateKey } from './date.js'

/** "HH:mm" -> 分钟数；非法返回 null */
export function timeToMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''))
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

/** 一段计划的时长（分钟） */
export function planDuration(item) {
  const start = timeToMinutes(item?.start)
  const end = timeToMinutes(item?.end)
  if (start === null || end === null || end <= start) return 0
  return end - start
}

/** 分钟数格式化为「1 小时 30 分」/「45 分钟」 */
export function formatMinutes(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0))
  const hours = Math.floor(total / 60)
  const rest = total % 60
  if (!hours) return `${rest} 分钟`
  if (!rest) return `${hours} 小时`
  return `${hours} 小时 ${rest} 分`
}

/** 是否为自动估算（未手动指定） */
export function isAutoEstimate(item) {
  const value = item?.plannedPomodoros
  if (value === null || value === undefined || value === '') return true
  return !Number.isFinite(Number(value))
}

/** 某段的预计番茄数：手动值优先，否则按当前档位向上取整 */
export function resolvePlannedPomodoros(item, focusMinutes) {
  const manual = Number(item?.plannedPomodoros)
  if (Number.isFinite(manual) && manual > 0) return Math.round(manual)
  const duration = planDuration(item)
  if (!duration) return 0
  const tier = Number(focusMinutes) > 0 ? Number(focusMinutes) : 25
  return Math.max(1, Math.ceil(duration / tier))
}

/** 周视图：返回包含该日期的周一至周日 7 个日期键 */
export function getWeekDates(dateKey) {
  const date = parseDateKey(dateKey) || new Date()
  const offset = (date.getDay() + 6) % 7
  const monday = new Date(date)
  monday.setDate(date.getDate() - offset)

  const days = []
  for (let index = 0; index < 7; index += 1) {
    const cursor = new Date(monday)
    cursor.setDate(monday.getDate() + index)
    days.push(toDateKey(cursor))
  }
  return days
}

/** 最近 N 天（含结束日期），按时间升序 */
export function getRecentDates(endDateKey, count) {
  const end = parseDateKey(endDateKey) || new Date()
  const days = []
  for (let index = count - 1; index >= 0; index -= 1) {
    const cursor = new Date(end)
    cursor.setDate(end.getDate() - index)
    days.push(toDateKey(cursor))
  }
  return days
}

/** 「12月8日 – 12月14日」 */
export function formatDateRange(startKey, endKey) {
  return `${formatMonthDayCn(startKey)} – ${formatMonthDayCn(endKey)}`
}

/**
 * 轻量状态：past 已过 / active 进行中 / upcoming 待开始 / future 未来
 * 只按时间先后判断，不做复杂状态机。
 */
export function planStatus(item, dateKey, todayKeyValue, now = new Date()) {
  if (dateKey < todayKeyValue) return 'past'
  if (dateKey > todayKeyValue) return 'future'

  const start = timeToMinutes(item?.start)
  const end = timeToMinutes(item?.end)
  if (start === null || end === null) return 'future'

  const current = now.getHours() * 60 + now.getMinutes()
  if (end <= current) return 'past'
  if (start <= current) return 'active'
  return 'upcoming'
}

/** 番茄记录的开始分钟（本地时区） */
function recordStartMinutes(record) {
  const date = new Date(record?.startedAt)
  if (Number.isNaN(date.getTime())) return null
  return date.getHours() * 60 + date.getMinutes()
}

/**
 * 汇总一天的计划与实际
 * @returns {{
 *   segments: Array<object>,
 *   plannedMinutes: number,
 *   plannedPomodoros: number,
 *   actualMinutes: number,
 *   actualPomodoros: number,
 *   rate: number | null
 * }}
 */
export function summarizeDay(items, records, focusMinutes) {
  const safeRecords = Array.isArray(records) ? records : []
  const segments = (Array.isArray(items) ? items : []).map((item) => {
    const start = timeToMinutes(item.start)
    const end = timeToMinutes(item.end)
    const matched = safeRecords.filter((record) => {
      const minute = recordStartMinutes(record)
      return minute !== null && start !== null && end !== null && minute >= start && minute < end
    })

    return {
      ...item,
      duration: planDuration(item),
      planned: resolvePlannedPomodoros(item, focusMinutes),
      auto: isAutoEstimate(item),
      actualCount: matched.length,
      actualMinutes: matched.reduce(
        (sum, record) => sum + (Number(record.durationMinutes) || 0),
        0
      )
    }
  })

  const plannedMinutes = segments.reduce((sum, item) => sum + item.duration, 0)
  const plannedPomodoros = segments.reduce((sum, item) => sum + item.planned, 0)
  const actualMinutes = safeRecords.reduce(
    (sum, record) => sum + (Number(record.durationMinutes) || 0),
    0
  )
  const actualPomodoros = safeRecords.length

  return {
    segments,
    plannedMinutes,
    plannedPomodoros,
    actualMinutes,
    actualPomodoros,
    rate: plannedPomodoros > 0 ? Math.round((actualPomodoros / plannedPomodoros) * 100) : null
  }
}

/** 合并多天汇总（周视图 / 趋势共用） */
export function mergeSummaries(summaries) {
  return summaries.reduce(
    (total, item) => ({
      plannedMinutes: total.plannedMinutes + item.plannedMinutes,
      plannedPomodoros: total.plannedPomodoros + item.plannedPomodoros,
      actualMinutes: total.actualMinutes + item.actualMinutes,
      actualPomodoros: total.actualPomodoros + item.actualPomodoros
    }),
    { plannedMinutes: 0, plannedPomodoros: 0, actualMinutes: 0, actualPomodoros: 0 }
  )
}
