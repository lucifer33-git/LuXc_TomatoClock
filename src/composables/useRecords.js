import { computed, ref } from 'vue'
import { todayKey } from '../utils/date.js'

/** 空统计的默认值，避免模板访问 undefined */
function createEmptySummary(date) {
  return {
    today: { date, count: 0, focusMinutes: 0 },
    totalCount: 0,
    totalFocusMinutes: 0,
    streak: 0,
    days: 0
  }
}

/**
 * 番茄记录组合式函数
 *
 * 设计：
 * - days：全部历史日期的汇总（来自 index.json），供日历着色使用，不做 7 天截断；
 * - selectedDate / selectedDay：当前选中的日期与当天明细，切换日期时按需读取单个日文件；
 * - 所有读写都通过 preload 暴露的 IPC 完成，渲染进程不直接接触文件系统。
 */
export function useRecords() {
  const hasDesktopApi = Boolean(window.tomato?.records)

  const today = ref(todayKey())
  const selectedDate = ref(today.value)
  const selectedDay = ref({ date: selectedDate.value, records: [] })
  const summary = ref(createEmptySummary(today.value))
  const days = ref([])
  const loading = ref(false)
  const error = ref('')

  // 防止快速切换日期时，旧请求晚返回覆盖新日期的数据
  let dayRequestId = 0

  /** 当天明细（按结束时间升序，由主进程保证顺序） */
  const selectedRecords = computed(() => selectedDay.value.records || [])

  /** 当天累计专注分钟数 */
  const selectedMinutes = computed(() =>
    selectedRecords.value.reduce((sum, item) => sum + (Number(item.durationMinutes) || 0), 0)
  )

  /** 读取某一天明细；只有仍处于选中状态才写入状态 */
  async function loadDay(date) {
    const api = window.tomato?.records
    if (!api) return
    const requestId = (dayRequestId += 1)
    const data = await api.getDay(date)
    if (requestId === dayRequestId && selectedDate.value === date) {
      selectedDay.value = data || { date, records: [] }
    }
  }

  /** 全量刷新：汇总、日历索引、当前选中日明细 */
  async function refreshAll() {
    if (!hasDesktopApi) {
      error.value = '记录功能仅在桌面应用中可用'
      return
    }

    loading.value = true
    error.value = ''
    try {
      today.value = todayKey()
      const [summaryData, daysData] = await Promise.all([
        window.tomato.records.getSummary(today.value),
        window.tomato.records.listDays()
      ])
      summary.value = summaryData || createEmptySummary(today.value)
      days.value = Array.isArray(daysData) ? daysData : []
      await loadDay(selectedDate.value)
    } catch (err) {
      error.value = `读取记录失败：${err?.message || err}`
    } finally {
      loading.value = false
    }
  }

  /** 切换选中日期并读取当天明细 */
  async function selectDate(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    selectedDate.value = date
    if (!hasDesktopApi) return
    try {
      await loadDay(date)
    } catch (err) {
      error.value = `读取记录失败：${err?.message || err}`
    }
  }

  /** 新增一条番茄记录，并自动把日历选中到该日期 */
  async function addRecord(payload) {
    const api = window.tomato?.records
    if (!api) throw new Error('记录功能不可用')

    const date = payload.date || todayKey()
    const result = await api.add({ ...payload, date })
    selectedDate.value = date
    await refreshAll()
    return result.record
  }

  /** 修改记录的简介 / feat / Markdown 详情 */
  async function updateRecord(id, patch, date = selectedDay.value.date) {
    const api = window.tomato?.records
    if (!api) throw new Error('记录功能不可用')

    const result = await api.update({ date, id, patch })
    await refreshAll()
    return result.record
  }

  /** 删除一条记录 */
  async function removeRecord(id, date = selectedDay.value.date) {
    const api = window.tomato?.records
    if (!api) throw new Error('记录功能不可用')

    await api.remove({ date, id })
    await refreshAll()
  }

  return {
    hasDesktopApi,
    today,
    selectedDate,
    selectedDay,
    selectedRecords,
    selectedMinutes,
    summary,
    days,
    loading,
    error,
    refreshAll,
    selectDate,
    addRecord,
    updateRecord,
    removeRecord
  }
}
