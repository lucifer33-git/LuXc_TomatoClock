<script setup>
/**
 * 计时主面板
 * - 顶部：专注 / 休息模式切换
 * - 中部：圆环倒计时（剩余比例）+ 状态文案
 * - 底部：开始 / 暂停 / 重置，以及专注时长 25 / 30 分钟切换
 *
 * 组件保持“纯展示”，所有计时状态由 App.vue 传入，交互通过事件抛给父级。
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

/* 圆环参数：viewBox 340，半径 160 */
const RADIUS = 160
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/** 剩余比例直接决定圆环缺口，剩余越少环越短 */
const dashOffset = computed(() => CIRCUMFERENCE * (1 - Math.min(1, Math.max(0, props.remainingRatio))))

const clockText = computed(() => formatClock(props.remainingSeconds))

const caption = computed(() => (props.mode === 'focus' ? 'FOCUS' : 'BREAK'))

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
  <section class="timer-panel">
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

    <!-- 圆环倒计时 -->
    <div class="ring-wrap">
      <svg class="ring" viewBox="0 0 340 340" aria-hidden="true">
        <circle class="ring-track" cx="170" cy="170" :r="RADIUS" />
        <circle
          class="ring-progress"
          cx="170"
          cy="170"
          :r="RADIUS"
          :stroke-dasharray="CIRCUMFERENCE"
          :stroke-dashoffset="dashOffset"
        />
      </svg>

      <div class="ring-inner">
        <span class="mode-caption">{{ caption }}</span>
        <span class="time-text" aria-live="off">{{ clockText }}</span>
        <span class="status-text">{{ statusText }}</span>
      </div>
    </div>

    <!-- 操作按钮 -->
    <div class="controls">
      <button type="button" class="btn-main" @click="toggle">
        <svg v-if="status === 'running'" width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
          <rect x="2.6" y="2" width="2.6" height="9" rx="1" fill="currentColor" />
          <rect x="7.8" y="2" width="2.6" height="9" rx="1" fill="currentColor" />
        </svg>
        <svg v-else width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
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
  </section>
</template>

<style scoped>
.timer-panel {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 20px;
  padding: 8px 16px 26px;
  color: #fff;
}

/* ------------------------------ 模式切换 ------------------------------ */
.mode-tabs {
  display: flex;
  gap: 4px;
  padding: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  -webkit-app-region: no-drag;
}

.mode-tab {
  padding: 8px 24px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.82);
  transition: background 0.2s ease, color 0.2s ease, box-shadow 0.2s ease;
}

.mode-tab:hover {
  color: #fff;
}

.mode-tab.active {
  background: rgba(255, 255, 255, 0.96);
  color: var(--accent-ink);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12);
}

/* ------------------------------ 圆环计时 ------------------------------ */
.ring-wrap {
  position: relative;
  width: clamp(252px, 46vh, 332px);
  aspect-ratio: 1 / 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ring {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
  overflow: visible;
}

.ring-track {
  fill: none;
  stroke: rgba(255, 255, 255, 0.2);
  stroke-width: 5;
}

.ring-progress {
  fill: none;
  stroke: rgba(255, 255, 255, 0.95);
  stroke-width: 5;
  stroke-linecap: round;
  transition: stroke-dashoffset 0.35s linear;
}

.ring-inner {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.mode-caption {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.34em;
  opacity: 0.62;
  /* 让字距在居中时视觉平衡 */
  text-indent: 0.34em;
}

.time-text {
  font-size: clamp(62px, 11.6vh, 86px);
  font-weight: 200;
  line-height: 1;
  letter-spacing: -0.025em;
  font-variant-numeric: tabular-nums;
}

.status-text {
  min-height: 18px;
  font-size: 12.5px;
  letter-spacing: 0.08em;
  opacity: 0.72;
}

/* ------------------------------ 操作按钮 ------------------------------ */
.controls {
  display: flex;
  align-items: center;
  gap: 12px;
  -webkit-app-region: no-drag;
}

.btn-main {
  min-width: 158px;
  height: 48px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border-radius: 999px;
  background: #fff;
  color: var(--accent-ink);
  font-size: 15px;
  font-weight: 600;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);
  transition: transform 0.12s ease, box-shadow 0.2s ease;
}

.btn-main:hover {
  transform: translateY(-1px);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.2);
}

.btn-main:active {
  transform: translateY(0) scale(0.98);
}

.btn-reset {
  height: 48px;
  padding: 0 20px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.42);
  color: #fff;
  font-size: 13px;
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
  min-height: 30px;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.74);
  -webkit-app-region: no-drag;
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
  padding: 5px 13px;
  border-radius: 999px;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.82);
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
