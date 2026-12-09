<script setup>
/**
 * 日志页长期计划时间线
 * - 横轴是日期，展示进行中与最近 30 天结束的长期计划；
 * - 条形填充到「今天」所在位置，直观看出当前进度落在哪一段；
 * - 里程碑用菱形节点标出，已完成里程碑实心显示；
 * - 没有可展示的计划时只占一条轻量空状态，不挤压日志主体。
 */
import { computed } from 'vue'
import { formatDateCn, parseDateKey } from '../utils/date.js'
import {
  addDays,
  formatPlanRange,
  milestoneStats,
  shouldShowOnTimeline
} from '../utils/longTerm.js'

const props = defineProps({
  plans: { type: Array, default: () => [] },
  today: { type: String, required: true },
  loading: { type: Boolean, default: false }
})

/** 用 UTC 天数做差，避免夏令时 / 时区导致进度偏移 */
function dayNumber(dateKey) {
  const date = parseDateKey(dateKey)
  if (!date) return 0
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000)
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/** 只展示进行中 + 最近结束的计划，按开始日期排序 */
const visiblePlans = computed(() =>
  props.plans
    .filter((plan) => shouldShowOnTimeline(plan, props.today))
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
)

/** 时间线范围：覆盖全部计划与今天，两侧各留 2 天 */
const range = computed(() => {
  if (!visiblePlans.value.length) return null
  let min = props.today
  let max = props.today
  for (const plan of visiblePlans.value) {
    if (plan.startDate < min) min = plan.startDate
    if (plan.endDate > max) max = plan.endDate
  }
  const start = addDays(min, -2)
  const end = addDays(max, 2)
  const days = Math.max(1, dayNumber(end) - dayNumber(start))
  return { start, end, days }
})

function percentOf(dateKey) {
  if (!range.value) return 0
  const offset = dayNumber(dateKey) - dayNumber(range.value.start)
  return clamp((offset / range.value.days) * 100, 0, 100)
}

const todayPercent = computed(() => percentOf(props.today))

/** 横轴 5 个等距刻度 */
const ticks = computed(() => {
  if (!range.value) return []
  return [0, 25, 50, 75, 100].map((percent, index) => {
    const offset = Math.round((range.value.days * percent) / 100)
    const date = addDays(range.value.start, offset)
    const parsed = parseDateKey(date)
    return {
      percent,
      label: parsed ? `${parsed.getMonth() + 1}/${parsed.getDate()}` : date,
      edge: index === 0 ? 'first' : index === 4 ? 'last' : 'mid'
    }
  })
})

const rows = computed(() =>
  visiblePlans.value.map((plan) => {
    const start = percentOf(plan.startDate)
    const end = percentOf(plan.endDate)
    const width = Math.max(1.5, end - start)
    const stats = milestoneStats(plan)

    let progress = 1
    if (plan.status === '进行中') {
      // 含今天在内计算，开始第一天也有可见进度，避免进度条看起来完全空白
      const elapsed = dayNumber(props.today) - dayNumber(plan.startDate) + 1
      const total = Math.max(1, dayNumber(plan.endDate) - dayNumber(plan.startDate) + 1)
      progress = clamp(elapsed / total, 0, 1)
    }

    return {
      ...plan,
      left: start,
      width,
      fillPercent: progress * 100,
      stats,
      statusClass:
        plan.status === '已完成' ? 'done' : plan.status === '已放弃' ? 'dropped' : 'active',
      milestones: (plan.milestones || []).map((milestone) => ({
        ...milestone,
        left: clamp(((percentOf(milestone.date) - start) / width) * 100, 0, 100)
      }))
    }
  })
)

const activeCount = computed(
  () => visiblePlans.value.filter((plan) => plan.status === '进行中').length
)
</script>

<template>
  <section class="lt-timeline">
    <header v-if="rows.length" class="lt-head">
      <div class="lt-head-title">
        <span class="lt-label">长期计划</span>
        <span class="lt-sub">进行中 {{ activeCount }} 个 · 最近结束的也会保留在这里</span>
      </div>
      <span class="lt-today-pill">今天 {{ formatDateCn(props.today) }}</span>
    </header>

    <div v-if="rows.length" class="lt-chart">
      <!-- 横轴日期 -->
      <div class="lt-axis">
        <span class="lt-label-spacer"></span>
        <div class="lt-axis-track">
          <span
            v-for="tick in ticks"
            :key="tick.percent"
            class="lt-tick"
            :class="tick.edge"
            :style="{ left: `${tick.percent}%` }"
          >
            {{ tick.label }}
          </span>
        </div>
      </div>

      <div class="lt-rows">
        <div
          class="lt-today-line"
          :style="{ '--today-percent': `${todayPercent}%` }"
          aria-hidden="true"
        >
          <span class="lt-today-tag">今天</span>
        </div>

        <div v-for="row in rows" :key="row.id" class="lt-row">
          <div class="lt-plan-label" :title="`${row.title}（${formatPlanRange(row)}）`">
            <span class="lt-plan-name">{{ row.title }}</span>
            <span class="lt-plan-meta">
              {{ row.stats.done }}/{{ row.stats.total }} 里程碑
            </span>
          </div>

          <div class="lt-track">
            <div
              class="lt-bar"
              :class="row.statusClass"
              :style="{ left: `${row.left}%`, width: `${row.width}%` }"
              :title="`${row.title}｜${formatPlanRange(row)}｜${row.status}`"
            >
              <span class="lt-bar-fill" :style="{ width: `${row.fillPercent}%` }"></span>
              <span
                v-for="milestone in row.milestones"
                :key="milestone.id"
                class="lt-milestone"
                :class="{ done: milestone.done }"
                :style="{ left: `${milestone.left}%` }"
                :title="`${milestone.date} · ${milestone.description}`"
              ></span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 没有长期计划时只占一条轻量提示 -->
    <div v-else-if="!loading" class="lt-empty">
      <span class="lt-label">长期计划</span>
      <span class="lt-empty-text">
        {{
          plans.length
            ? '暂无进行中或最近 30 天结束的长期计划。'
            : '还没有长期计划。去「计划 → 长期计划」创建目标后，这里会显示时间线、里程碑和今天的位置。'
        }}
      </span>
    </div>
  </section>
</template>

<style scoped>
.lt-timeline {
  flex: 0 0 auto;
  padding: 10px 24px 12px;
  border-bottom: 1px solid var(--line);
  /* 今天徽标需要完整露出，不因容器裁切而只显示一部分 */
  overflow: visible;
}

.lt-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 7px;
}

.lt-head-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.lt-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: var(--ink);
}

.lt-sub {
  font-size: 10px;
  color: var(--ink-soft);
}

.lt-today-pill {
  flex: 0 0 auto;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 9.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

/* ------------------------------ 图表 ------------------------------ */
.lt-axis {
  display: flex;
  align-items: flex-end;
  height: 17px;
}

.lt-label-spacer {
  flex: 0 0 148px;
}

.lt-axis-track {
  position: relative;
  flex: 1 1 auto;
  height: 100%;
}

.lt-tick {
  position: absolute;
  bottom: 0;
  color: #a89b90;
  font-size: 9px;
  line-height: 1;
  transform: translateX(-50%);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.lt-tick.first {
  transform: none;
}

.lt-tick.last {
  transform: translateX(-100%);
}

.lt-rows {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 5px;
  /* 顶部预留一条窄带给「今天」徽标，避免压住计划条与里程碑 */
  padding-top: 16px;
}

/* 横跨所有计划的今天竖线；左侧让出与标题列相同的宽度，内部按百分比定位 */
.lt-today-line {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 148px;
  right: 0;
  z-index: 2;
  pointer-events: none;
}

.lt-today-line::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: var(--today-percent);
  width: 1px;
  background: var(--accent);
  opacity: 0.55;
}

.lt-today-tag {
  position: absolute;
  top: 1px;
  left: var(--today-percent);
  z-index: 3;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--accent);
  color: #fff;
  font-size: 8px;
  line-height: 1.5;
  transform: translateX(-50%);
  white-space: nowrap;
}

.lt-row {
  display: flex;
  align-items: center;
  min-height: 22px;
}

.lt-plan-label {
  flex: 0 0 148px;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding-right: 10px;
}

.lt-plan-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--ink);
}

.lt-plan-meta {
  flex: 0 0 auto;
  font-size: 9px;
  color: #a89b90;
  font-variant-numeric: tabular-nums;
}

.lt-track {
  position: relative;
  flex: 1 1 auto;
  height: 18px;
  border-radius: 999px;
  background: #f4eee8;
}

.lt-bar {
  position: absolute;
  top: 3px;
  height: 12px;
  min-width: 6px;
  border-radius: 999px;
  background: var(--accent-soft);
  overflow: visible;
}

.lt-bar-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  opacity: 0.72;
}

.lt-bar.done {
  background: #e1f5ec;
}

.lt-bar.done .lt-bar-fill {
  background: #2f9e76;
  opacity: 0.8;
}

.lt-bar.dropped {
  background: #f1ece7;
}

.lt-bar.dropped .lt-bar-fill {
  background: #b3a69c;
  opacity: 0.6;
}

.lt-milestone {
  position: absolute;
  top: 50%;
  width: 7px;
  height: 7px;
  border: 1.5px solid #fff;
  border-radius: 2px;
  background: #fff;
  box-shadow: 0 0 0 1px var(--accent);
  transform: translate(-50%, -50%) rotate(45deg);
  cursor: help;
}

.lt-milestone.done {
  background: var(--accent);
}

.lt-bar.done .lt-milestone {
  box-shadow: 0 0 0 1px #2f9e76;
}

.lt-bar.done .lt-milestone.done {
  background: #2f9e76;
}

.lt-bar.dropped .lt-milestone {
  box-shadow: 0 0 0 1px #a89b90;
}

/* ------------------------------ 空状态 ------------------------------ */
.lt-empty {
  display: flex;
  align-items: baseline;
  gap: 9px;
  padding: 3px 0 1px;
}

.lt-empty-text {
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

@media (max-width: 1000px) {
  .lt-label-spacer,
  .lt-plan-label {
    flex-basis: 118px;
  }

  .lt-today-line {
    left: 118px;
  }
}
</style>
