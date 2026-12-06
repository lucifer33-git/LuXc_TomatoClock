import { computed, onBeforeUnmount, ref } from 'vue'

/**
 * 倒计时组合式函数
 * 设计要点：
 * 1. 使用「结束时间戳」计算剩余时间，而不是每秒减一，避免定时器漂移；
 * 2. 组件卸载时自动清理定时器；
 * 3. 状态机：idle（待开始）→ running（计时中）→ paused（已暂停）/ finished（已完成）。
 *
 * @param {(info: { totalSeconds: number }) => void} onFinish 计时归零时的回调
 */
export function useTimer(onFinish) {
  const totalSeconds = ref(25 * 60)
  const remainingMs = ref(totalSeconds.value * 1000)
  const status = ref('idle')

  let tickTimer = null
  let endTimestamp = 0

  /** 剩余秒数（向上取整，保证 00:01 到 00:00 的观感自然） */
  const remainingSeconds = computed(() => Math.max(0, Math.ceil(remainingMs.value / 1000)))

  /** 剩余比例 0 ~ 1，用于圆环进度 */
  const remainingRatio = computed(() => {
    if (!totalSeconds.value) return 0
    return Math.min(1, Math.max(0, remainingMs.value / (totalSeconds.value * 1000)))
  })

  function stopTicking() {
    if (tickTimer) {
      clearInterval(tickTimer)
      tickTimer = null
    }
  }

  /** 根据结束时间戳刷新剩余时间 */
  function tick() {
    remainingMs.value = Math.max(0, endTimestamp - Date.now())
    if (remainingMs.value <= 0) {
      stopTicking()
      status.value = 'finished'
      onFinish?.({ totalSeconds: totalSeconds.value })
    }
  }

  /** 重新设置总时长并回到待开始状态 */
  function reset(seconds = totalSeconds.value) {
    stopTicking()
    totalSeconds.value = Math.max(1, Math.floor(seconds))
    remainingMs.value = totalSeconds.value * 1000
    status.value = 'idle'
  }

  /** 开始 / 继续 */
  function start() {
    if (status.value === 'running') return
    // 已完成或没有剩余时间时，重新开始一轮
    if (status.value === 'finished' || remainingMs.value <= 0) {
      remainingMs.value = totalSeconds.value * 1000
    }
    endTimestamp = Date.now() + remainingMs.value
    status.value = 'running'
    tick()
    stopTicking()
    // 200ms 刷新一次，圆环与秒数都足够顺滑，同时开销很小
    tickTimer = setInterval(tick, 200)
  }

  /** 暂停：把结束时间戳换算回剩余毫秒数 */
  function pause() {
    if (status.value !== 'running') return
    remainingMs.value = Math.max(0, endTimestamp - Date.now())
    stopTicking()
    status.value = remainingMs.value <= 0 ? 'finished' : 'paused'
  }

  /** 开始 / 暂停切换 */
  function toggle() {
    if (status.value === 'running') pause()
    else start()
  }

  onBeforeUnmount(stopTicking)

  return {
    totalSeconds,
    remainingSeconds,
    remainingRatio,
    status,
    start,
    pause,
    toggle,
    reset
  }
}
