import { ref } from 'vue'
import { todayKey } from '../utils/date.js'

/**
 * 每日计划组合式函数
 *
 * - 按天读取 / 保存，切日期时用请求序号丢弃过期结果；
 * - 所有修改先更新本地列表再整体保存，保存结果以主进程归一化后的顺序为准；
 * - 计划与 records 完全独立，不读写现有记录文件。
 */
export function usePlans() {
  const hasPlansApi = Boolean(window.tomato?.plans)

  const selectedDate = ref(todayKey())
  const items = ref([])
  const loading = ref(false)
  const saving = ref(false)
  const error = ref('')

  let loadTicket = 0
  let saveTicket = 0

  /** 读取并保持主进程返回的顺序（用户可手动上移 / 下移） */
  function normalizeList(list) {
    return Array.isArray(list) ? [...list] : []
  }

  async function loadDay(date) {
    if (!hasPlansApi) {
      error.value = '计划功能仅在桌面应用中可用'
      return
    }
    const ticket = (loadTicket += 1)
    loading.value = true
    error.value = ''
    try {
      const data = await window.tomato.plans.getDay(date)
      if (ticket !== loadTicket || selectedDate.value !== date) return
      items.value = normalizeList(data?.items)
    } catch (err) {
      if (ticket === loadTicket && selectedDate.value === date) {
        error.value = `读取计划失败：${err?.message || err}`
      }
    } finally {
      if (ticket === loadTicket) loading.value = false
    }
  }

  /** 切换日期：先清空旧内容，避免短暂显示上一天的安排 */
  async function selectDate(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    if (date === selectedDate.value) {
      await loadDay(date)
      return
    }
    selectedDate.value = date
    items.value = []
    await loadDay(date)
  }

  /** 覆盖保存当前日期的计划；只有最后一次保存的结果会回写界面 */
  async function persist() {
    if (!hasPlansApi) return
    const date = selectedDate.value
    const snapshot = items.value.map((item) => ({ ...item }))
    const ticket = (saveTicket += 1)
    saving.value = true
    try {
      const data = await window.tomato.plans.saveDay(date, snapshot)
      if (ticket === saveTicket && selectedDate.value === date) {
        items.value = normalizeList(data?.items)
      }
    } catch (err) {
      if (ticket === saveTicket) error.value = `保存计划失败：${err?.message || err}`
    } finally {
      if (ticket === saveTicket) saving.value = false
    }
  }

  function createId() {
    return `plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  }

  /** 新增一个时间段，返回新条目 id */
  function addItem({ start, end, title = '', plannedPomodoros = null }) {
    const item = { id: createId(), start, end, title, plannedPomodoros }
    items.value = [...items.value, item]
    persist()
    return item.id
  }

  function updateItem(id, patch) {
    items.value = items.value.map((item) =>
      item.id === id ? { ...item, ...patch } : item
    )
    persist()
  }

  function removeItem(id) {
    items.value = items.value.filter((item) => item.id !== id)
    persist()
  }

  /** 用 AI 解析结果整体替换当天计划（确认后才会调用） */
  function replaceItems(nextItems) {
    items.value = (Array.isArray(nextItems) ? nextItems : []).map((item) => ({ ...item }))
    return persist()
  }

  /** 上移 / 下移：在当前排序中交换位置 */
  function moveItem(id, direction) {
    const list = [...items.value]
    const index = list.findIndex((item) => item.id === id)
    const target = index + direction
    if (index < 0 || target < 0 || target >= list.length) return
    ;[list[index], list[target]] = [list[target], list[index]]
    items.value = list
    persist()
  }

  /** 手动设置预计番茄数；传空恢复自动估算 */
  function setEstimate(id, value) {
    if (value === '' || value === null || value === undefined) {
      updateItem(id, { plannedPomodoros: null })
      return
    }
    const number = Math.round(Number(value))
    if (!Number.isFinite(number)) return
    updateItem(id, { plannedPomodoros: Math.min(24, Math.max(1, number)) })
  }

  return {
    hasPlansApi,
    selectedDate,
    items,
    loading,
    saving,
    error,
    selectDate,
    refresh: () => loadDay(selectedDate.value),
    addItem,
    updateItem,
    removeItem,
    replaceItems,
    moveItem,
    setEstimate
  }
}
