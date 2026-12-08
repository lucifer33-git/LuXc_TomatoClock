import { ref } from 'vue'

/**
 * 长期计划组合式函数
 * - 与每日计划分开调用 plans:list/save/remove-long-term；
 * - 读取用请求序号丢弃过期结果；
 * - 保存成功后重新读取，保证排序与主进程归一化结果一致。
 */
export function useLongTermPlans() {
  const hasApi = Boolean(window.tomato?.plans?.listLongTerm)

  const plans = ref([])
  const loading = ref(false)
  const saving = ref(false)
  const error = ref('')

  let loadTicket = 0

  async function load() {
    if (!hasApi) {
      error.value = '长期计划功能仅在桌面应用中可用'
      return
    }
    const ticket = (loadTicket += 1)
    loading.value = true
    error.value = ''
    try {
      const list = await window.tomato.plans.listLongTerm()
      if (ticket !== loadTicket) return
      plans.value = Array.isArray(list) ? list : []
    } catch (err) {
      if (ticket === loadTicket) {
        error.value = `读取长期计划失败：${err?.message || err}`
      }
    } finally {
      if (ticket === loadTicket) loading.value = false
    }
  }

  async function save(payload) {
    if (!hasApi) {
      error.value = '长期计划功能仅在桌面应用中可用'
      return null
    }
    saving.value = true
    error.value = ''
    try {
      // 深拷贝去掉 Vue 响应式代理，避免 contextBridge / IPC 结构化克隆失败
      const plain = JSON.parse(JSON.stringify(payload))
      const plan = await window.tomato.plans.saveLongTerm(plain)
      await load()
      return plan
    } catch (err) {
      error.value = `保存长期计划失败：${err?.message || err}`
      return null
    } finally {
      saving.value = false
    }
  }

  async function remove(id) {
    if (!hasApi) return false
    saving.value = true
    error.value = ''
    try {
      const result = await window.tomato.plans.removeLongTerm(id)
      await load()
      return Boolean(result?.removed)
    } catch (err) {
      error.value = `删除长期计划失败：${err?.message || err}`
      return false
    } finally {
      saving.value = false
    }
  }

  /** 勾选 / 取消里程碑：基于当前计划整体保存，避免额外增加 IPC */
  async function toggleMilestone(plan, milestoneId) {
    if (!plan) return null
    const next = {
      ...plan,
      milestones: (plan.milestones || []).map((item) =>
        item.id === milestoneId ? { ...item, done: !item.done } : item
      )
    }
    return save(next)
  }

  return {
    hasApi,
    plans,
    loading,
    saving,
    error,
    load,
    save,
    remove,
    toggleMilestone
  }
}
