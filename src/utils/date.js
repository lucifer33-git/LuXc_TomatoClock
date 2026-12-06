/**
 * 日期与时间格式化工具
 * 注意：统一使用本地时区生成 YYYY-MM-DD，避免 toISOString() 的 UTC 偏移导致“跨天”。
 */

export const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

/** 把 Date 转成本地日期键：YYYY-MM-DD */
export function toDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** 今天的日期键 */
export function todayKey(now = new Date()) {
  return toDateKey(now)
}

/** 把秒数格式化为 mm:ss（用于倒计时展示） */
export function formatClock(totalSeconds) {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safeSeconds / 60)
  const seconds = safeSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

/** 把 ISO 时间字符串格式化为 HH:mm（本地时区） */
export function formatTime(isoString) {
  if (!isoString) return '--:--'
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return '--:--'
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** 把日期键格式化为「12月6日 周六」 */
export function formatDateCn(dateKey) {
  const date = new Date(`${dateKey}T00:00:00`)
  if (Number.isNaN(date.getTime())) return dateKey
  return `${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAY_CN[date.getDay()]}`
}

/** 解析日期键为本地 Date；非法输入返回 null */
export function parseDateKey(dateKey) {
  const date = new Date(`${dateKey}T00:00:00`)
  return Number.isNaN(date.getTime()) ? null : date
}

/** 格式化为「2026年12月6日 周日」 */
export function formatFullDateCn(dateKey) {
  const date = parseDateKey(dateKey)
  if (!date) return dateKey
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAY_CN[date.getDay()]}`
}

/** 格式化为「12月6日」 */
export function formatMonthDayCn(dateKey) {
  const date = parseDateKey(dateKey)
  if (!date) return dateKey
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

/** 把开始 / 结束时间格式化为「10:50 – 11:15」 */
export function formatTimeRange(startIso, endIso) {
  return `${formatTime(startIso)} – ${formatTime(endIso)}`
}
