<script setup>
/**
 * 应用根组件
 * 职责：
 * 1. 组合计时器与日志两个组合式函数；
 * 2. 管理模式（专注 / 休息）、专注时长与本次专注的开始时间；
 * 3. 专注结束时弹出记录窗口（简介 / feat / Markdown）并切换到休息；
 * 4. 管理日志日历、卡片详情与 Markdown 编辑保存。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import TitleBar from './components/TitleBar.vue'
import SideNav from './components/SideNav.vue'
import FocusStage from './components/FocusStage.vue'
import TimerBar from './components/TimerBar.vue'
import LogPanel from './components/LogPanel.vue'
import PlanPanel from './components/PlanPanel.vue'
import DataPanel from './components/DataPanel.vue'
import ReviewPanel from './components/ReviewPanel.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import RecordDialog from './components/RecordDialog.vue'
import RecordDetail from './components/RecordDetail.vue'
import { useTimer } from './composables/useTimer.js'
import { useRecords } from './composables/useRecords.js'
import { formatClock, todayKey } from './utils/date.js'
import { playChime } from './utils/sound.js'

/* ------------------------------ 基础状态 ------------------------------ */
const mode = ref('focus') // focus | break
const focusMinutes = ref(25) // 25 | 30

/** 主区域视图：log 日志 | focus 专注氛围 | plan 每日计划 | data 数据面板 | review 复习 | settings 设置 */
const activeView = ref('log')

/** 当前模式对应的总秒数：休息固定 15 分钟 */
const totalSeconds = computed(() => (mode.value === 'focus' ? focusMinutes.value : 15) * 60)

/** 本次计时真正的开始时间，用于记录卡片上的起止时间 */
const sessionStartedAt = ref(null)

/* ------------------------------ 日志数据 ------------------------------ */
const {
  today,
  selectedDate,
  selectedRecords,
  summary,
  days,
  error: recordsError,
  refreshAll,
  selectDate,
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

/** 专注结束后的记录弹窗 */
const dialog = ref({ visible: false, session: null })
const saving = ref(false)

/** 卡片详情弹窗 */
const detail = ref({ visible: false, record: null })
const detailSaving = ref(false)

/** 专注 / 休息结束时的统一处理 */
function handleTimerFinish() {
  const finishedMode = mode.value
  const minutes = finishedMode === 'focus' ? focusMinutes.value : 15
  const endedAt = new Date()
  const endedAtIso = endedAt.toISOString()

  playChime(finishedMode)
  window.tomato?.notify?.({
    title: finishedMode === 'focus' ? '番茄钟完成' : '休息结束',
    body:
      finishedMode === 'focus'
        ? `刚刚完成了 ${minutes} 分钟专注，花 10 秒记下这次成果吧。`
        : '休息好了，开始下一轮专注吧。'
  })

  if (finishedMode === 'focus') {
    const startedAt =
      sessionStartedAt.value || new Date(endedAt.getTime() - minutes * 60 * 1000).toISOString()

    sessionStartedAt.value = null
    // 若详情页正开着，先收起，避免两个弹窗叠在一起
    detail.value = { visible: false, record: null }
    dialog.value = {
      visible: true,
      session: { durationMinutes: minutes, startedAt, endedAt: endedAtIso }
    }
    // 先打开记录弹窗；随后切换到休息，watch 会自动把计时器重置为 15:00
    mode.value = 'break'
  } else {
    sessionStartedAt.value = null
    mode.value = 'focus'
  }
}

/** 模式或专注时长变化时，重置计时器与本次开始时间 */
watch([mode, focusMinutes], () => {
  sessionStartedAt.value = null
  resetTimer(totalSeconds.value)
})

/** 窗口标题实时显示剩余时间，方便在任务栏查看 */
watchEffect(() => {
  const label = mode.value === 'focus' ? '专注' : '休息'
  document.title = `${formatClock(remainingSeconds.value)} · ${label}`
})

/* ------------------------------ 计时交互 ------------------------------ */
/** 从待开始 / 已完成状态启动时记录开始时间；暂停后继续不重复记录 */
function handleToggle() {
  if (timerStatus.value === 'idle' || timerStatus.value === 'finished') {
    sessionStartedAt.value = new Date().toISOString()
  }
  toggleTimer()
}

function handleReset() {
  sessionStartedAt.value = null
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

/** 左侧导航切换主区域视图 */
function changeView(view) {
  if (!['focus', 'plan', 'log', 'data', 'review', 'settings'].includes(view)) return
  activeView.value = view
}

/** 各页面的「未配置，去设置」统一跳转到设置页；顺带收起详情弹窗 */
function openSettings() {
  detail.value = { visible: false, record: null }
  activeView.value = 'settings'
}

/* ------------------------------ 记录弹窗 ------------------------------ */
function closeDialog() {
  dialog.value = { visible: false, session: null }
}

/** 保存一条新的番茄记录 */
async function handleDialogSave(form) {
  const session = dialog.value.session
  if (!session) return

  saving.value = true
  try {
    await addRecord({
      date: todayKey(),
      durationMinutes: session.durationMinutes,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      summary: form.summary,
      feats: form.feats,
      detailMarkdown: form.detailMarkdown
    })
    closeDialog()
  } catch (error) {
    window.alert(`保存失败：${error?.message || error}`)
  } finally {
    saving.value = false
  }
}

/* ------------------------------ 日志与详情 ------------------------------ */
function handleSelectDate(date) {
  selectDate(date)
}

function openDetail(record) {
  detail.value = { visible: true, record: { ...record } }
}

function closeDetail() {
  detail.value = { visible: false, record: null }
}

/** 保存详情页的简介 / feat / Markdown */
async function handleDetailSave(form) {
  const current = detail.value.record
  if (!current) return

  detailSaving.value = true
  try {
    const updated = await updateRecord(current.id, form, current.date)
    detail.value = { visible: true, record: updated }
  } catch (error) {
    window.alert(`保存失败：${error?.message || error}`)
  } finally {
    detailSaving.value = false
  }
}

/** 删除当前详情记录 */
async function handleDetailDelete() {
  const current = detail.value.record
  if (!current) return

  const name = current.summary || '未填写简介'
  if (!window.confirm(`确定删除「${name}」这条记录吗？`)) return

  detailSaving.value = true
  try {
    await removeRecord(current.id, current.date)
    closeDetail()
  } catch (error) {
    window.alert(`删除失败：${error?.message || error}`)
  } finally {
    detailSaving.value = false
  }
}

/** 从其它窗口切回应用时，若已跨天则刷新到新的一天 */
function handleWindowFocus() {
  if (todayKey() !== today.value) refreshAll()
}

onMounted(() => {
  resetTimer(totalSeconds.value)
  refreshAll()
  window.addEventListener('focus', handleWindowFocus)
})

onBeforeUnmount(() => {
  window.removeEventListener('focus', handleWindowFocus)
})
</script>

<template>
  <div class="app" :class="mode === 'focus' ? 'is-focus' : 'is-break'">
    <TitleBar />

    <div class="shell">
      <!-- 左侧图标导航：日志不再常驻，而是按需切换 -->
      <SideNav :active="activeView" @change="changeView" />

      <main class="workspace">
        <!-- 日志用 v-show 保活，切换视图后日历的年 / 月状态不会丢失 -->
        <LogPanel
          v-show="activeView === 'log'"
          :today="today"
          :selected-date="selectedDate"
          :summary="summary"
          :records="selectedRecords"
          :days="days"
          :error="recordsError"
          :active="activeView === 'log'"
          @select-date="handleSelectDate"
          @open-record="openDetail"
        />

        <!-- 计划页：独立按天存储，切日期只读一个小文件 -->
        <PlanPanel
          v-show="activeView === 'plan'"
          :focus-minutes="focusMinutes"
          :today="today"
          :days="days"
          :active="activeView === 'plan'"
          @open-settings="openSettings"
        />

        <!-- 数据面板：进入时重新拉取，记录新增后通过 days 变化自动刷新 -->
        <DataPanel
          v-show="activeView === 'data'"
          :days="days"
          :focus-minutes="focusMinutes"
          :today="today"
          :active="activeView === 'data'"
          @open-settings="openSettings"
        />

        <!-- 复习页：每日抽题与错题本，进入时重新读取知识点 -->
        <ReviewPanel
          v-show="activeView === 'review'"
          :active="activeView === 'review'"
          @open-settings="openSettings"
        />

        <!-- 设置页：AI Key / Base URL / 模型，仅保存在用户数据目录 -->
        <SettingsPanel v-show="activeView === 'settings'" :active="activeView === 'settings'" />

        <FocusStage
          v-if="activeView === 'focus'"
          :mode="mode"
          :status="timerStatus"
          :remaining-ratio="remainingRatio"
          :summary="summary"
        />
      </main>
    </div>

    <!-- 底部常驻计时条 -->
    <TimerBar
      :mode="mode"
      :status="timerStatus"
      :remaining-seconds="remainingSeconds"
      :remaining-ratio="remainingRatio"
      :focus-minutes="focusMinutes"
      @toggle="handleToggle"
      @reset="handleReset"
      @switch-mode="switchMode"
      @update:focus-minutes="changeFocusMinutes"
    />

    <RecordDialog
      :visible="dialog.visible"
      :session="dialog.session"
      :saving="saving"
      @save="handleDialogSave"
      @cancel="closeDialog"
    />

    <RecordDetail
      :visible="detail.visible"
      :record="detail.record"
      :saving="detailSaving"
      @close="closeDetail"
      @save="handleDetailSave"
      @remove="handleDetailDelete"
      @open-settings="openSettings"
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

/* 标题栏与底部计时条之间的主区域：左侧导航 + 内容 */
.shell {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  gap: 14px;
  padding: 2px 18px 14px 16px;
}

.workspace {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
}
</style>
