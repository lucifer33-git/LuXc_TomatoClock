<script setup>
/**
 * 应用根组件
 * 职责：
 * 1. 组合计时器与记录两个组合式函数；
 * 2. 管理模式（专注 / 休息）与专注时长（25 / 30 分钟）；
 * 3. 专注结束时弹出记录窗口并切换到休息；
 * 4. 处理记录的新增、编辑、删除。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import TitleBar from './components/TitleBar.vue'
import TimerPanel from './components/TimerPanel.vue'
import LogPanel from './components/LogPanel.vue'
import RecordDialog from './components/RecordDialog.vue'
import { useTimer } from './composables/useTimer.js'
import { useRecords } from './composables/useRecords.js'
import { formatClock, todayKey } from './utils/date.js'
import { playChime } from './utils/sound.js'

/* ------------------------------ 基础状态 ------------------------------ */
const mode = ref('focus') // focus | break
const focusMinutes = ref(25) // 25 | 30

/** 当前模式对应的总秒数：休息固定 15 分钟 */
const totalSeconds = computed(() => (mode.value === 'focus' ? focusMinutes.value : 15) * 60)

/* ------------------------------ 记录数据 ------------------------------ */
const {
  dateKey,
  dayRecords,
  summary,
  days,
  error: recordsError,
  refresh: refreshRecords,
  addRecord,
  updateRecord,
  removeRecord
} = useRecords()

/* ------------------------------ 计时器 ------------------------------ */
const {
  remainingSeconds,
  remainingRatio,
  status: timerStatus,
  toggle: toggleTimer,
  reset: resetTimer
} = useTimer(handleTimerFinish)

/** 记录弹窗状态：create 新增 / edit 编辑 */
const dialog = ref({ visible: false, mode: 'create', record: null })
const saving = ref(false)

/** 专注 / 休息结束时的统一处理 */
function handleTimerFinish() {
  const finishedMode = mode.value
  const minutes = finishedMode === 'focus' ? focusMinutes.value : 15
  const completedAt = new Date().toISOString()

  playChime(finishedMode)
  window.tomato?.notify?.({
    title: finishedMode === 'focus' ? '番茄钟完成' : '休息结束',
    body:
      finishedMode === 'focus'
        ? `刚刚完成了 ${minutes} 分钟专注，花 10 秒记下做了什么吧。`
        : '休息好了，开始下一轮专注吧。'
  })

  if (finishedMode === 'focus') {
    // 先打开记录弹窗；随后切换到休息，watch 会自动把计时器重置为 15:00
    dialog.value = {
      visible: true,
      mode: 'create',
      record: { focusMinutes: minutes, completedAt, task: '', note: '' }
    }
    mode.value = 'break'
  } else {
    mode.value = 'focus'
  }
}

/** 模式或专注时长变化时，重置为新时长的待开始状态 */
watch([mode, focusMinutes], () => {
  resetTimer(totalSeconds.value)
})

/** 窗口标题实时显示剩余时间，方便在任务栏查看 */
watchEffect(() => {
  const label = mode.value === 'focus' ? '专注' : '休息'
  document.title = `${formatClock(remainingSeconds.value)} · ${label}`
})

/* ------------------------------ 交互处理 ------------------------------ */
function handleReset() {
  resetTimer(totalSeconds.value)
}

function switchMode(next) {
  if (next === mode.value) return
  mode.value = next
}

function changeFocusMinutes(minutes) {
  if (focusMinutes.value === minutes) return
  focusMinutes.value = minutes
}

/** 打开编辑弹窗 */
function openEditDialog(record) {
  dialog.value = { visible: true, mode: 'edit', record: { ...record } }
}

function closeDialog() {
  dialog.value = { visible: false, mode: 'create', record: null }
}

/** 保存新增或编辑 */
async function handleDialogSave(form) {
  const current = dialog.value.record
  if (!current) return

  saving.value = true
  try {
    if (dialog.value.mode === 'edit') {
      await updateRecord(current.id, { task: form.task, note: form.note })
    } else {
      await addRecord({
        date: dateKey.value,
        focusMinutes: current.focusMinutes,
        completedAt: current.completedAt,
        task: form.task,
        note: form.note
      })
    }
    closeDialog()
  } catch (error) {
    window.alert(`保存失败：${error?.message || error}`)
  } finally {
    saving.value = false
  }
}

/** 删除记录前需要二次确认 */
async function handleDelete(record) {
  const name = record.task || '未填写事项'
  if (!window.confirm(`确定删除「${name}」这条记录吗？`)) return

  try {
    await removeRecord(record.id)
  } catch (error) {
    window.alert(`删除失败：${error?.message || error}`)
  }
}

/** 从其它窗口切回应用时，若已跨天则刷新到新的一天 */
function handleWindowFocus() {
  if (todayKey() !== dateKey.value) refreshRecords()
}

onMounted(() => {
  resetTimer(totalSeconds.value)
  refreshRecords()
  window.addEventListener('focus', handleWindowFocus)
})

onBeforeUnmount(() => {
  window.removeEventListener('focus', handleWindowFocus)
})
</script>

<template>
  <div class="app" :class="mode === 'focus' ? 'is-focus' : 'is-break'">
    <TitleBar />

    <main class="workspace">
      <TimerPanel
        :mode="mode"
        :status="timerStatus"
        :remaining-seconds="remainingSeconds"
        :remaining-ratio="remainingRatio"
        :focus-minutes="focusMinutes"
        @toggle="toggleTimer"
        @reset="handleReset"
        @switch-mode="switchMode"
        @update:focus-minutes="changeFocusMinutes"
      />

      <LogPanel
        :date-key="dateKey"
        :summary="summary"
        :records="dayRecords"
        :days="days"
        :error="recordsError"
        @edit="openEditDialog"
        @delete="handleDelete"
      />
    </main>

    <RecordDialog
      :visible="dialog.visible"
      :mode="dialog.mode"
      :record="dialog.record"
      :saving="saving"
      @save="handleDialogSave"
      @cancel="closeDialog"
    />
  </div>
</template>

<style scoped>
.app {
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: background-color 0.45s ease;
}

/* 专注：暖珊瑚红；休息：薄荷绿。使用 CSS 变量让子组件共享强调色 */
.app.is-focus {
  --accent: #e05b4f;
  --accent-ink: #a83a2f;
  --accent-soft: #fbe7e2;
  --accent-ring: rgba(224, 91, 79, 0.18);
  background: #e05b4f;
}

.app.is-break {
  --accent: #2f9e76;
  --accent-ink: #1d6b50;
  --accent-soft: #e1f5ec;
  --accent-ring: rgba(47, 158, 118, 0.18);
  background: #37a47c;
}

.workspace {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  gap: 22px;
  padding: 6px 24px 24px;
}
</style>
