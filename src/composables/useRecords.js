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
 * 数据来源：preload 暴露的 window.tomato.records（主进程负责落盘）
 * 这里只做状态缓存与刷新，所有读写都经过 IPC，渲染进程不直接接触文件系统。
 */
export function useRecords() {
  const hasDesktopApi = Boolean(window.tomato?.records)

  const dateKey = ref(todayKey())
  const day = ref({ date: dateKey.value, records: [] })
  const summary = ref(createEmptySummary(dateKey.value))
  const days = ref([])
  const loading = ref(false)
  const error = ref('')

  /** 今日记录列表（按完成时间升序，由主进程保证顺序） */
  const dayRecords = computed(() => day.value.records || [])

  /** 从主进程重新读取今日记录、汇总与历史天数 */
  async function refresh() {
    if (!hasDesktopApi) {
      error.value = '记录功能仅在桌面应用中可用'
      return
    }

    loading.value = true
    error.value = ''
    try {
      const currentKey = todayKey()
      dateKey.value = currentKey
      // 三个请求彼此独立，并行读取更快
      const [dayData, summaryData, daysData] = await Promise.all([
        window.tomato.records.getDay(currentKey),
        window.tomato.records.getSummary(currentKey),
        window.tomato.records.listDays()
      ])
      day.value = dayData || { date: currentKey, records: [] }
      summary.value = summaryData || createEmptySummary(currentKey)
      days.value = Array.isArray(daysData) ? daysData : []
    } catch (err) {
      error.value = `读取记录失败：${err?.message || err}`
    } finally {
      loading.value = false
    }
  }

  /** 新增一条番茄记录 */
  async function addRecord(payload) {
    const api = window.tomato?.records
    if (!api) throw new Error('记录功能不可用')
    await api.add({ ...payload, date: payload.date || dateKey.value })
    await refresh()
  }

  /** 修改记录的事项与备注 */
  async function updateRecord(id, patch) {
    const api = window.tomato?.records
    if (!api) throw new Error('记录功能不可用')
    await api.update({ date: dateKey.value, id, patch })
    await refresh()
  }

  /** 删除一条记录 */
  async function removeRecord(id) {
    const api = window.tomato?.records
    if (!api) throw new Error('记录功能不可用')
    await api.remove({ date: dateKey.value, id })
    await refresh()
  }

  return {
    hasDesktopApi,
    dateKey,
    day,
    dayRecords,
    summary,
    days,
    loading,
    error,
    refresh,
    addRecord,
    updateRecord,
    removeRecord
  }
}
