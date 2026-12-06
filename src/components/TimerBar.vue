<script setup>
/**
 * 底部常驻计时条
 * - 从左到右：专注 / 休息切换、剩余时间与状态、开始暂停、重置、时长选择
 * - 高度固定为 78px，弱化视觉存在感，把主区域让给日志与专注氛围页
 * - 顶部有一条 2px 的剩余进度线，替代原来的大圆环
 *
 * 组件保持纯展示：计时状态全部由 App.vue 传入，交互通过事件抛出。
 */
import { computed } from 'vue'
import { formatClock } from '../utils/date.js'

const props = defineProps({
  mode: { type: String, required: true }, // focus | break
  status: { type: String, required: true }, // idle | running | paused | finished
  remainingSeconds: { type: Number, required: true },
  remainingRatio: { type: Number, required: true },
  focusMinutes: { type: Number, required: true }
})

const emit = defineEmits(['toggle', 'reset', 'switch-mode', 'update:focusMinutes'])

const clockText = computed(() => formatClock(props.remainingSeconds))

const statusText = computed(() => {
  if (props.status === 'running') return props.mode === 'focus' ? '专注中' : '休息中'
  if (props.status === 'paused') return '已暂停'
  if (props.status === 'finished') return '已完成'
  return '准备开始'
})

const mainLabel = computed(() => {
  if (props.status === 'running') return '暂停'
  if (props.status === 'paused') return '继续'
  return '开始'
})

/** 计时进行 / 暂停时锁定时长选择，避免误触重置当前进度 */
const durationLocked = computed(() => props.status === 'running' || props.status === 'paused')

/** 进度线宽度：剩余越少，线越短 */
const progressWidth = computed(() => `${Math.min(100, Math.max(0, props.remainingRatio * 100))}%`)

function toggle() {
  emit('toggle')
}

function reset() {
  emit('reset')
}

function switchMode(next) {
  emit('switch-mode', next)
}

function changeMinutes(minutes) {
  emit('update:focusMinutes', minutes)
}
</script>

<template>
  <footer class="timer-bar">
    <!-- 顶部剩余进度线，低调提示当前进度 -->
    <span class="bar-progress" :style="{ width: progressWidth }" aria-hidden="true"></span>

    <!-- 模式切换 -->
    <div class="mode-tabs" role="tablist" aria-label="计时模式">
      <button
        type="button"
        class="mode-tab"
        :class="{ active: mode === 'focus' }"
        role="tab"
        :aria-selected="mode === 'focus'"
        @click="switchMode('focus')"
      >
        专注
      </button>
      <button
        type="button"
        class="mode-tab"
        :class="{ active: mode === 'break' }"
        role="tab"
        :aria-selected="mode === 'break'"
        @click="switchMode('break')"
      >
        休息
      </button>
    </div>

    <!-- 剩余时间与状态 -->
    <div class="time-cluster">
      <span class="time-text" aria-live="off">{{ clockText }}</span>
      <span class="status-text">{{ statusText }}</span>
    </div>

    <!-- 开始 / 暂停 / 重置 -->
    <div class="controls">
      <button type="button" class="btn-main" @click="toggle">
        <svg v-if="status === 'running'" width="12" height="12" viewBox="0 0 13 13" fill="none" aria-hidden="true">
          <rect x="2.6" y="2" width="2.6" height="9" rx="1" fill="currentColor" />
          <rect x="7.8" y="2" width="2.6" height="9" rx="1" fill="currentColor" />
        </svg>
        <svg v-else width="12" height="12" viewBox="0 0 13 13" fill="none" aria-hidden="true">
          <path d="M3.6 2.3c0-.6.6-1 1.1-.7l6 3.6c.5.3.5 1 0 1.3l-6 3.6c-.5.3-1.1-.1-1.1-.7V2.3z" fill="currentColor" />
        </svg>
        <span>{{ mainLabel }}</span>
      </button>

      <button type="button" class="btn-reset" @click="reset">重置</button>
    </div>

    <!-- 专注时长选择；休息固定 15 分钟 -->
    <div v-if="mode === 'focus'" class="duration-row">
      <span class="duration-label">专注时长</span>
      <div class="segmented" role="group" aria-label="专注时长">
        <button
          type="button"
          :class="{ active: focusMinutes === 25 }"
          :disabled="durationLocked"
          @click="changeMinutes(25)"
        >
          25 分钟
        </button>
        <button
          type="button"
          :class="{ active: focusMinutes === 30 }"
          :disabled="durationLocked"
          @click="changeMinutes(30)"
        >
          30 分钟
        </button>
      </div>
    </div>
    <div v-else class="duration-row">
      <span class="duration-hint">休息 15 分钟 · 放松一下，看看远处</span>
    </div>
  </footer>
</template>

<style scoped>
.timer-bar {
  position: relative;
  flex: 0 0 78px;
  height: 78px;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 24px;
  color: #fff;
  background: rgba(0, 0, 0, 0.1);
  border-top: 1px solid rgba(255, 255, 255, 0.14);
  -webkit-app-region: no-drag;
}

/* 顶部剩余进度线 */
.bar-progress {
  position: absolute;
  top: 0;
  left: 0;
  height: 2px;
  border-radius: 0 2px 2px 0;
  background: rgba(255, 255, 255, 0.62);
  transition: width 0.35s linear;
}

/* ------------------------------ 模式切换 ------------------------------ */
.mode-tabs {
  display: flex;
  gap: 3px;
  padding: 3px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
}

.mode-tab {
  padding: 6px 16px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.8);
  transition: background 0.18s ease, color 0.18s ease;
}

.mode-tab:hover {
  color: #fff;
}

.mode-tab.active {
  background: rgba(255, 255, 255, 0.95);
  color: var(--accent-ink);
  font-weight: 600;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.12);
}

/* ------------------------------ 时间与状态 ------------------------------ */
.time-cluster {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 96px;
}

.time-text {
  font-size: 34px;
  font-weight: 300;
  line-height: 1.05;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
}

.status-text {
  font-size: 10.5px;
  letter-spacing: 0.08em;
  opacity: 0.66;
}

/* ------------------------------ 操作按钮 ------------------------------ */
.controls {
  display: flex;
  align-items: center;
  gap: 9px;
}

.btn-main {
  min-width: 112px;
  height: 40px;
  padding: 0 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  border-radius: 999px;
  background: #fff;
  color: var(--accent-ink);
  font-size: 13.5px;
  font-weight: 600;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.14);
  transition: transform 0.12s ease, box-shadow 0.2s ease;
}

.btn-main:hover {
  transform: translateY(-1px);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.18);
}

.btn-main:active {
  transform: translateY(0) scale(0.98);
}

.btn-reset {
  height: 40px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.38);
  font-size: 12.5px;
  letter-spacing: 0.04em;
  transition: background 0.18s ease;
}

.btn-reset:hover {
  background: rgba(255, 255, 255, 0.12);
}

/* ------------------------------ 时长选择 ------------------------------ */
.duration-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
  font-size: 11.5px;
  color: rgba(255, 255, 255, 0.72);
  white-space: nowrap;
}

.duration-label {
  letter-spacing: 0.06em;
}

.duration-hint {
  letter-spacing: 0.04em;
}

.segmented {
  display: flex;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
}

.segmented button {
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 11.5px;
  color: rgba(255, 255, 255, 0.8);
  transition: background 0.18s ease, color 0.18s ease;
}

.segmented button:hover:not(:disabled) {
  color: #fff;
}

.segmented button.active {
  background: rgba(255, 255, 255, 0.92);
  color: var(--accent-ink);
  font-weight: 600;
}

.segmented button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
