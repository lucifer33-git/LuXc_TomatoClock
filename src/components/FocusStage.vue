<script setup>
/**
 * 专注氛围页
 * - 展示一个呼吸感的圆环进度，但不重复显示剩余时间数字（数字在底部计时条）
 * - 圆环中心是当前模式与状态文案
 * - 底部是今日番茄、今日专注分钟与连续天数，帮助进入专注状态
 */
import { computed } from 'vue'

const props = defineProps({
  mode: { type: String, required: true }, // focus | break
  status: { type: String, required: true }, // idle | running | paused | finished
  remainingRatio: { type: Number, required: true },
  summary: { type: Object, required: true }
})

/* 圆环参数：viewBox 360，半径 168 */
const RADIUS = 168
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/** 剩余比例决定圆环长度，与底部计时条的进度线保持同步 */
const dashOffset = computed(() => CIRCUMFERENCE * (1 - Math.min(1, Math.max(0, props.remainingRatio))))

const caption = computed(() => (props.mode === 'focus' ? 'FOCUS' : 'BREAK'))

const title = computed(() => {
  if (props.mode === 'break') return '松一口气'
  if (props.status === 'running') return '保持专注'
  if (props.status === 'paused') return '稍作停顿'
  return '准备开始'
})

const hint = computed(() => {
  if (props.mode === 'break') return '休息片刻，看看远处'
  if (props.status === 'running') return '计时在底部进行，专注当下'
  if (props.status === 'paused') return '随时可以继续'
  return '在底部计时条选择时长并开始'
})

const todayCount = computed(() => props.summary?.today?.count || 0)
const todayMinutes = computed(() => props.summary?.today?.focusMinutes || 0)
const streak = computed(() => props.summary?.streak || 0)
</script>

<template>
  <section class="focus-stage" :class="{ 'is-running': status === 'running' }">
    <div class="stage-ring">
      <svg class="ring" viewBox="0 0 360 360" aria-hidden="true">
        <circle class="ring-track" cx="180" cy="180" :r="RADIUS" />
        <circle
          class="ring-progress"
          cx="180"
          cy="180"
          :r="RADIUS"
          :stroke-dasharray="CIRCUMFERENCE"
          :stroke-dashoffset="dashOffset"
        />
      </svg>

      <div class="stage-inner">
        <span class="stage-caption">{{ caption }}</span>
        <p class="stage-title">{{ title }}</p>
        <p class="stage-hint">{{ hint }}</p>
      </div>
    </div>

    <div class="stage-stats">
      <div class="stat-item">
        <strong>{{ todayCount }}</strong>
        <span>今日番茄</span>
      </div>
      <i class="stat-sep" aria-hidden="true"></i>
      <div class="stat-item">
        <strong>{{ todayMinutes }}</strong>
        <span>今日专注 / 分钟</span>
      </div>
      <i class="stat-sep" aria-hidden="true"></i>
      <div class="stat-item">
        <strong>{{ streak }}</strong>
        <span>连续天数</span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.focus-stage {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 26px;
  color: #fff;
}

/* ------------------------------ 氛围圆环 ------------------------------ */
.stage-ring {
  position: relative;
  width: clamp(238px, 40vh, 320px);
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
  stroke: rgba(255, 255, 255, 0.16);
  stroke-width: 4;
}

.ring-progress {
  fill: none;
  stroke: rgba(255, 255, 255, 0.86);
  stroke-width: 4;
  stroke-linecap: round;
  transition: stroke-dashoffset 0.35s linear;
}

/* 计时中让圆环轻微呼吸，静止时保持安静 */
.focus-stage.is-running .ring-progress {
  animation: ring-breathe 4s ease-in-out infinite;
}

@keyframes ring-breathe {
  0%,
  100% {
    opacity: 0.86;
  }
  50% {
    opacity: 0.5;
  }
}

.stage-inner {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  text-align: center;
}

.stage-caption {
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.38em;
  /* 让字距在居中时视觉平衡 */
  text-indent: 0.38em;
  opacity: 0.6;
}

.stage-title {
  font-size: 23px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.stage-hint {
  font-size: 11.5px;
  letter-spacing: 0.04em;
  opacity: 0.66;
}

/* ------------------------------ 今日统计 ------------------------------ */
.stage-stats {
  display: flex;
  align-items: center;
  gap: 22px;
}

.stat-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}

.stat-item strong {
  font-size: 22px;
  font-weight: 300;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.stat-item span {
  font-size: 10.5px;
  letter-spacing: 0.05em;
  opacity: 0.62;
}

.stat-sep {
  width: 1px;
  height: 26px;
  background: rgba(255, 255, 255, 0.24);
}
</style>
