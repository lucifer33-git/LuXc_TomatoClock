<script setup>
/**
 * 数据面板
 * - 按天 / 按周对比「计划 vs 实际」：计划时长、预计番茄、实际专注、完成番茄、完成率；
 * - 每段计划展示计划几个、实际几个，实际归属以番茄开始时间所在时间段为准；
 * - 趋势用最近 7 / 30 天的手写 SVG 柱状图，可切换完成率 / 专注时长；
 * - 数据全部来自 records 索引、日记录与 plans 文件，不额外存储。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { formatDateCn, formatFullDateCn, formatMonthDayCn, todayKey } from '../utils/date.js'
import {
  formatDateRange,
  formatMinutes,
  getRecentDates,
  getWeekDates,
  mergeSummaries,
  resolvePlannedPomodoros,
  summarizeDay
} from '../utils/plans.js'
import { getAiStatus, unwrapAi } from '../utils/ai.js'
import { longTermOverview } from '../utils/longTerm.js'

const props = defineProps({
  days: { type: Array, default: () => [] },
  focusMinutes: { type: Number, default: 25 },
  today: { type: String, default: todayKey() },
  active: { type: Boolean, default: false }
})

const emit = defineEmits(['open-settings'])

const range = ref('day') // day | week
const anchor = ref(props.today)
const planMap = ref({})
const recordMap = ref({})
const loading = ref(false)
const error = ref('')
const trendDays = ref(7)
const trendMetric = ref('rate') // rate | focus

const hasApi = Boolean(window.tomato?.plans && window.tomato?.records)

let requestTicket = 0

/* ------------------------------ AI 今日评估 ------------------------------ */
const aiStatus = ref(null)
const aiSummary = ref(null)
const aiSummaryLoading = ref(false)
const aiSummaryError = ref('')
let aiTicket = 0

async function loadAiSummary() {
  if (!props.active || !window.tomato?.ai) return
  const ticket = (aiTicket += 1)
  aiSummaryError.value = ''
  try {
    const status = await getAiStatus()
    if (ticket !== aiTicket) return
    aiStatus.value = status
    if (!status.configured) {
      aiSummary.value = null
      return
    }

    const stored = unwrapAi(await window.tomato.ai.getDailySummary(props.today))
    if (ticket !== aiTicket) return
    if (stored) {
      aiSummary.value = stored
      return
    }
    await generateAiSummary(ticket)
  } catch (error) {
    if (ticket === aiTicket) aiSummaryError.value = error?.message || '读取 AI 评估失败'
  }
}

async function generateAiSummary(ticket) {
  if (!props.active || !aiStatus.value?.configured) return
  const currentTicket = ticket || (aiTicket += 1)

  // 今天没有记录时不调用 AI，避免无意义消耗
  try {
    const day = await window.tomato.records.getDay(props.today)
    if (currentTicket !== aiTicket) return
    if (!day?.records?.length) {
      aiSummary.value = null
      return
    }
  } catch (error) {
    if (currentTicket === aiTicket) {
      aiSummaryError.value = error?.message || '读取今日记录失败'
    }
    return
  }

  aiSummaryLoading.value = true
  aiSummaryError.value = ''
  try {
    const result = unwrapAi(await window.tomato.ai.dailySummary({ date: props.today }))
    if (currentTicket === aiTicket) aiSummary.value = result
  } catch (error) {
    if (currentTicket === aiTicket) aiSummaryError.value = error?.message || 'AI 评估失败'
  } finally {
    if (currentTicket === aiTicket) aiSummaryLoading.value = false
  }
}

function regenerateAiSummary() {
  const ticket = (aiTicket += 1)
  aiSummary.value = null
  generateAiSummary(ticket)
}

function goSettings() {
  emit('open-settings')
}

function verdictClass(verdict) {
  if (verdict === '有效') return 'good'
  if (verdict === '部分有效') return 'partial'
  return 'bad'
}

/* ------------------------------ 长期计划进度 ------------------------------ */
const longTermPlans = ref([])
const longTermInvestment = ref({})

async function loadLongTerm() {
  if (!props.active || !window.tomato?.plans?.listLongTerm) return
  try {
    const list = await window.tomato.plans.listLongTerm()
    longTermPlans.value = Array.isArray(list) ? list : []
  } catch {
    // 长期计划读取失败不影响 records / plans 的统计
    longTermPlans.value = []
  }
  try {
    const data = window.tomato.plans.longTermInvestment
      ? await window.tomato.plans.longTermInvestment()
      : {}
    longTermInvestment.value = data && typeof data === 'object' ? data : {}
  } catch {
    longTermInvestment.value = {}
  }
}

const longTermStats = computed(() => longTermOverview(longTermPlans.value))

/** 所有长期计划关联时间段累计的实际番茄数 */
const longTermInvested = computed(() =>
  Object.values(longTermInvestment.value).reduce(
    (sum, entry) => sum + (Number(entry?.total) || 0),
    0
  )
)

/* ------------------------------ 数据加载 ------------------------------ */
const rangeDates = computed(() =>
  range.value === 'day' ? [anchor.value] : getWeekDates(anchor.value)
)

const daysMap = computed(() => {
  const map = {}
  props.days.forEach((day) => {
    map[day.date] = day
  })
  return map
})

async function loadAll() {
  if (!props.active || !hasApi) {
    if (!hasApi) error.value = '数据面板仅在桌面应用中可用'
    return
  }

  const ticket = (requestTicket += 1)
  loading.value = true
  error.value = ''

  try {
    const planDates = [
      ...new Set([...rangeDates.value, ...getRecentDates(props.today, trendDays.value)])
    ]
    const missingPlanDates = planDates.filter(
      (date) => !Object.prototype.hasOwnProperty.call(planMap.value, date)
    )

    const [planData, recordData] = await Promise.all([
      missingPlanDates.length
        ? window.tomato.plans.getDays(missingPlanDates)
        : Promise.resolve([]),
      window.tomato.records.getDays(rangeDates.value)
    ])
    if (ticket !== requestTicket) return

    if (planData.length) {
      const nextPlans = { ...planMap.value }
      planData.forEach((day) => {
        nextPlans[day.date] = Array.isArray(day.items) ? day.items : []
      })
      planMap.value = nextPlans
    }

    const nextRecords = { ...recordMap.value }
    recordData.forEach((day) => {
      nextRecords[day.date] = Array.isArray(day.records) ? day.records : []
    })
    recordMap.value = nextRecords
  } catch (err) {
    if (ticket === requestTicket) error.value = `读取数据失败：${err?.message || err}`
  } finally {
    if (ticket === requestTicket) loading.value = false
  }
}

watch(
  () => props.active,
  (active) => {
    if (!active) return
    // 每次进入面板都丢弃缓存，确保刚编辑过的计划立即生效
    planMap.value = {}
    recordMap.value = {}
    loadAll()
    loadAiSummary()
    loadLongTerm()
  }
)

watch(
  () => props.days,
  () => {
    if (props.active) {
      loadAll()
      loadAiSummary()
      loadLongTerm()
    }
  }
)

watch([range, anchor, trendDays], () => {
  if (props.active) loadAll()
})

onMounted(() => {
  if (props.active) {
    loadAll()
    loadAiSummary()
    loadLongTerm()
  }
})

/* ------------------------------ 日期导航 ------------------------------ */
const dateLabel = computed(() => {
  if (range.value === 'day') return formatFullDateCn(anchor.value)
  const dates = rangeDates.value
  return formatDateRange(dates[0], dates[6])
})

function shiftAnchor(step) {
  const date = new Date(`${anchor.value}T00:00:00`)
  date.setDate(date.getDate() + step)
  anchor.value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`
}

function switchRange(next) {
  if (range.value === next) return
  range.value = next
}

function onDateInput(event) {
  const value = event.target.value
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) anchor.value = value
}

/* ------------------------------ 汇总计算 ------------------------------ */
const daySummaries = computed(() =>
  rangeDates.value.map((date) => ({
    date,
    summary: summarizeDay(planMap.value[date] || [], recordMap.value[date] || [], props.focusMinutes)
  }))
)

const totals = computed(() => {
  const merged = mergeSummaries(daySummaries.value.map((item) => item.summary))
  return {
    ...merged,
    rate:
      merged.plannedPomodoros > 0
        ? Math.round((merged.actualPomodoros / merged.plannedPomodoros) * 100)
        : null
  }
})

const primarySummary = computed(() => daySummaries.value[0]?.summary || null)

/** 不在任何计划时间段内的实际番茄数 */
const unplannedCount = computed(() => {
  if (range.value === 'day') {
    const summary = primarySummary.value
    if (!summary) return 0
    return Math.max(
      0,
      summary.actualPomodoros - summary.segments.reduce((sum, item) => sum + item.actualCount, 0)
    )
  }
  return Math.max(
    0,
    totals.value.actualPomodoros -
      daySummaries.value.reduce(
        (sum, day) =>
          sum + day.summary.segments.reduce((inner, item) => inner + item.actualCount, 0),
        0
      )
  )
})

const hasRangeData = computed(() =>
  daySummaries.value.some(
    (day) => day.summary.segments.length > 0 || day.summary.actualPomodoros > 0
  )
)

function achievementClass(segment) {
  if (!segment.planned) return 'none'
  if (segment.actualCount >= segment.planned) return 'met'
  if (segment.actualCount > 0) return 'partial'
  return 'unmet'
}

/* ------------------------------ 趋势图 ------------------------------ */
const trendRows = computed(() => {
  const dates = getRecentDates(props.today, trendDays.value)
  return dates.map((date) => {
    const day = daysMap.value[date] || { count: 0, focusMinutes: 0 }
    const plans = planMap.value[date] || []
    const planned = plans.reduce(
      (sum, item) => sum + resolvePlannedPomodoros(item, props.focusMinutes),
      0
    )
    return {
      date,
      label: formatMonthDayCn(date),
      shortLabel: `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`,
      count: Number(day.count) || 0,
      focusMinutes: Number(day.focusMinutes) || 0,
      planned,
      rate: planned > 0 ? Math.round(((Number(day.count) || 0) / planned) * 100) : null
    }
  })
})

const chart = computed(() => {
  const metric = trendMetric.value
  const rows = trendRows.value
  const values = rows
    .map((row) => (metric === 'rate' ? row.rate : row.focusMinutes))
    .filter((value) => value !== null && value !== undefined)

  const maxRaw = values.length ? Math.max(...values) : 0
  const maxValue =
    metric === 'rate' ? Math.max(100, Math.ceil(maxRaw / 20) * 20) : Math.max(30, Math.ceil(maxRaw / 30) * 30)

  const hasData = rows.some((row) =>
    metric === 'rate' ? row.rate !== null : row.focusMinutes > 0
  )

  const width = 720
  const height = 200
  const plotLeft = 40
  const plotRight = 12
  const plotTop = 16
  const plotBottom = 30
  const plotWidth = width - plotLeft - plotRight
  const plotHeight = height - plotTop - plotBottom
  const slot = plotWidth / rows.length
  const barWidth = Math.max(5, Math.min(46, slot * 0.52))

  const bars = rows.map((row, index) => {
    const value = metric === 'rate' ? row.rate : row.focusMinutes
    const ratio = value === null ? 0 : Math.max(0, Math.min(1, value / maxValue))
    const barHeight = value === null ? 0 : Math.max(2, ratio * plotHeight)
    return {
      ...row,
      value,
      x: plotLeft + slot * index + (slot - barWidth) / 2,
      y: plotTop + plotHeight - barHeight,
      width: barWidth,
      height: barHeight,
      showLabel: rows.length <= 7
    }
  })

  const ticks = [0, 0.5, 1].map((ratio) => ({
    y: plotTop + plotHeight - plotHeight * ratio,
    label:
      metric === 'rate'
        ? `${Math.round(maxValue * ratio)}%`
        : `${Math.round(maxValue * ratio)}`
  }))

  return {
    metric,
    rows,
    bars,
    ticks,
    hasData,
    width,
    height,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    plotWidth,
    plotHeight,
    baseline: plotTop + plotHeight
  }
})

/** 30 天时只显示部分横轴标签，避免拥挤 */
function showAxisLabel(index) {
  if (trendDays.value <= 7) return true
  return index % 5 === 0 || index === trendRows.value.length - 1
}
</script>

<template>
  <section class="data-panel">
    <header class="panel-head">
      <div class="head-text">
        <p class="eyebrow">数据面板</p>
        <h2 class="panel-title">{{ dateLabel }}</h2>
      </div>

      <div class="head-controls">
        <div class="segmented" role="group" aria-label="统计范围">
          <button type="button" :class="{ active: range === 'day' }" @click="switchRange('day')">
            按天
          </button>
          <button type="button" :class="{ active: range === 'week' }" @click="switchRange('week')">
            按周
          </button>
        </div>

        <div class="date-nav">
          <button
            type="button"
            class="nav-arrow"
            aria-label="上一段"
            @click="shiftAnchor(range === 'day' ? -1 : -7)"
          >
            ‹
          </button>
          <input type="date" class="date-input" :value="anchor" @change="onDateInput" />
          <button
            type="button"
            class="nav-arrow"
            aria-label="下一段"
            @click="shiftAnchor(range === 'day' ? 1 : 7)"
          >
            ›
          </button>
          <button v-if="anchor !== today" type="button" class="today-jump" @click="anchor = today">
            回到今天
          </button>
        </div>
      </div>
    </header>

    <div class="data-body">
      <p v-if="error" class="panel-error">{{ error }}</p>
      <p v-if="loading" class="loading-line">读取中…</p>

      <!-- AI 今日学习评估：无 key 时只显示去设置入口 -->
      <section class="ai-summary-card">
        <header class="ai-summary-head">
          <div class="ai-summary-title">
            <span class="ai-badge">AI 学习评估</span>
            <span
              v-if="aiSummary"
              class="ai-verdict"
              :class="verdictClass(aiSummary.verdict)"
            >
              {{ aiSummary.verdict }}
            </span>
          </div>
          <button
            v-if="aiStatus?.configured && aiSummary && !aiSummaryLoading"
            type="button"
            class="ai-refresh"
            @click="regenerateAiSummary"
          >
            重新评估
          </button>
        </header>

        <p v-if="aiSummaryLoading" class="ai-summary-line">AI 正在评估今日学习效果…</p>
        <p v-else-if="aiSummaryError" class="ai-summary-error">{{ aiSummaryError }}</p>

        <template v-else-if="aiSummary">
          <p class="ai-summary-comment">{{ aiSummary.comment }}</p>
          <ul v-if="aiSummary.evidence?.length" class="ai-evidence">
            <li v-for="(item, index) in aiSummary.evidence" :key="index">{{ item }}</li>
          </ul>
        </template>

        <div v-else-if="!aiStatus?.configured" class="ai-summary-empty">
          <button type="button" class="ai-settings-btn" @click="goSettings">
            未配置，去设置
          </button>
          <span>配置后可自动判断今天的学习是否有效，并提供依据。</span>
        </div>

        <p v-else class="ai-summary-line">
          今天还没有可评估的番茄记录，完成并记录一个番茄后会自动生成。
        </p>
      </section>

      <!-- 核心指标 -->
      <div class="kpi-grid">
        <div class="kpi-card">
          <p class="kpi-label">计划</p>
          <p class="kpi-value">{{ formatMinutes(totals.plannedMinutes) }}</p>
          <p class="kpi-sub">预计 {{ totals.plannedPomodoros }} 个番茄</p>
        </div>

        <div class="kpi-card">
          <p class="kpi-label">实际专注</p>
          <p class="kpi-value">{{ formatMinutes(totals.actualMinutes) }}</p>
          <p class="kpi-sub">完成 {{ totals.actualPomodoros }} 个番茄</p>
        </div>

        <div class="kpi-card rate-card">
          <p class="kpi-label">完成率</p>
          <p class="kpi-value accent">{{ totals.rate === null ? '—' : `${totals.rate}%` }}</p>
          <div class="rate-track" aria-hidden="true">
            <span
              class="rate-fill"
              :style="{ width: `${Math.min(100, totals.rate || 0)}%` }"
            ></span>
          </div>
          <p class="kpi-sub">
            {{ totals.rate === null ? '还没有计划' : '实际番茄 / 预计番茄' }}
          </p>
        </div>

        <div class="kpi-card">
          <p class="kpi-label">长期计划</p>
          <p class="kpi-value accent">
            {{ longTermStats.total ? `${longTermStats.done}/${longTermStats.total}` : '—' }}
          </p>
          <div class="rate-track" aria-hidden="true">
            <span
              class="rate-fill"
              :style="{ width: `${longTermStats.percent}%` }"
            ></span>
          </div>
          <p class="kpi-sub">
            <template v-if="longTermStats.total">
              里程碑完成 · {{ longTermStats.activeCount }} 个进行中
              <template v-if="longTermInvested"> · 已投入 {{ longTermInvested }} 个番茄</template>
            </template>
            <template v-else>
              {{ longTermStats.totalCount ? '长期计划还没有里程碑' : '还没有长期计划' }}
            </template>
          </p>
        </div>
      </div>

      <!-- 计划达成 -->
      <section class="board-card">
        <header class="card-head">
          <h3 class="card-title">计划达成</h3>
          <span v-if="range === 'week'" class="card-sub">按天展开</span>
        </header>

        <div v-if="!hasRangeData && !loading" class="empty">
          <div class="empty-mark" aria-hidden="true"></div>
          <p class="empty-title">这一{{ range === 'day' ? '天' : '周' }}还没有计划或记录</p>
          <p class="empty-sub">去「计划」页安排时间段，或先完成一个番茄。</p>
        </div>

        <!-- 单日 -->
        <template v-else-if="range === 'day'">
          <div v-if="primarySummary" class="segment-list">
            <div
              v-for="segment in primarySummary.segments"
              :key="segment.id"
              class="segment-row"
            >
              <span class="seg-time">{{ segment.start }} – {{ segment.end }}</span>
              <span class="seg-title" :class="{ placeholder: !segment.title }">
                {{ segment.title || '未命名时间段' }}
              </span>
              <span class="seg-duration">{{ formatMinutes(segment.duration) }}</span>
              <span class="seg-counts" :class="achievementClass(segment)">
                <span>计划 {{ segment.planned }}</span>
                <span class="count-sep">/</span>
                <span>实际 {{ segment.actualCount }}</span>
              </span>
            </div>
            <p v-if="!primarySummary.segments.length" class="board-hint">
              这一天没有计划，实际完成 {{ primarySummary.actualPomodoros }} 个番茄。
            </p>
          </div>

          <p v-if="unplannedCount > 0" class="board-hint">
            另有 {{ unplannedCount }} 个番茄不在计划时间段内。
          </p>
        </template>

        <!-- 周视图 -->
        <template v-else>
          <div class="week-list">
            <div v-for="day in daySummaries" :key="day.date" class="week-group">
              <header class="week-day-head">
                <span class="week-day-label">{{ formatDateCn(day.date) }}</span>
                <span class="week-day-total">
                  计划 {{ day.summary.plannedPomodoros }} · 实际
                  {{ day.summary.actualPomodoros }}
                </span>
              </header>

              <div v-if="day.summary.segments.length" class="segment-list">
                <div
                  v-for="segment in day.summary.segments"
                  :key="segment.id"
                  class="segment-row compact"
                >
                  <span class="seg-time">{{ segment.start }} – {{ segment.end }}</span>
                  <span class="seg-title" :class="{ placeholder: !segment.title }">
                    {{ segment.title || '未命名时间段' }}
                  </span>
                  <span class="seg-counts" :class="achievementClass(segment)">
                    <span>计划 {{ segment.planned }}</span>
                    <span class="count-sep">/</span>
                    <span>实际 {{ segment.actualCount }}</span>
                  </span>
                </div>
              </div>
              <p v-else class="week-empty">
                未安排计划<template v-if="day.summary.actualPomodoros">
                  · 实际 {{ day.summary.actualPomodoros }} 个</template
                >
              </p>
            </div>
          </div>
        </template>
      </section>

      <!-- 趋势 -->
      <section class="board-card trend-card">
        <header class="card-head">
          <div>
            <h3 class="card-title">趋势</h3>
            <p class="card-sub">最近 {{ trendDays }} 天的每日走势</p>
          </div>
          <div class="trend-controls">
            <div class="segmented small" role="group" aria-label="趋势天数">
              <button type="button" :class="{ active: trendDays === 7 }" @click="trendDays = 7">
                7 天
              </button>
              <button type="button" :class="{ active: trendDays === 30 }" @click="trendDays = 30">
                30 天
              </button>
            </div>
            <div class="segmented small" role="group" aria-label="趋势指标">
              <button
                type="button"
                :class="{ active: trendMetric === 'rate' }"
                @click="trendMetric = 'rate'"
              >
                完成率
              </button>
              <button
                type="button"
                :class="{ active: trendMetric === 'focus' }"
                @click="trendMetric = 'focus'"
              >
                专注时长
              </button>
            </div>
          </div>
        </header>

        <div class="chart-wrap">
          <svg
            v-if="chart.hasData"
            class="trend-svg"
            :viewBox="`0 0 ${chart.width} ${chart.height}`"
            role="img"
            :aria-label="`最近 ${trendDays} 天${chart.metric === 'rate' ? '完成率' : '专注时长'}走势`"
          >
            <!-- 网格与刻度 -->
            <g>
              <line
                v-for="tick in chart.ticks"
                :key="tick.y"
                :x1="chart.plotLeft"
                :x2="chart.width - chart.plotRight"
                :y1="tick.y"
                :y2="tick.y"
                stroke="#efe7df"
                stroke-width="1"
              />
              <text
                v-for="tick in chart.ticks"
                :key="`label-${tick.y}`"
                :x="chart.plotLeft - 8"
                :y="tick.y + 3"
                text-anchor="end"
                class="axis-label"
              >
                {{ tick.label }}
              </text>
            </g>

            <!-- 柱状 -->
            <g>
              <rect
                v-for="(bar, index) in chart.bars"
                :key="bar.date"
                :x="bar.x"
                :y="bar.value === null ? chart.baseline - 2 : bar.y"
                :width="bar.width"
                :height="bar.value === null ? 2 : bar.height"
                rx="3"
                :class="[
                  'trend-bar',
                  { empty: bar.value === null, focus: chart.metric === 'focus' }
                ]"
              >
                <title>
                  {{ bar.label }}：
                  {{
                    chart.metric === 'rate'
                      ? bar.rate === null
                        ? '没有计划'
                        : `${bar.rate}%（计划 ${bar.planned}，实际 ${bar.count}）`
                      : `${bar.focusMinutes} 分钟`
                  }}
                </title>
              </rect>

              <text
                v-for="(bar, index) in chart.bars"
                v-show="bar.showLabel && bar.value !== null"
                :key="`value-${bar.date}`"
                :x="bar.x + bar.width / 2"
                :y="bar.y - 5"
                text-anchor="middle"
                class="value-label"
              >
                {{ chart.metric === 'rate' ? `${bar.value}%` : bar.value }}
              </text>

              <text
                v-for="(bar, index) in chart.bars"
                v-show="showAxisLabel(index)"
                :key="`axis-${bar.date}`"
                :x="bar.x + bar.width / 2"
                :y="chart.height - 9"
                text-anchor="middle"
                class="x-label"
              >
                {{ bar.shortLabel }}
              </text>
            </g>
          </svg>

          <div v-else class="chart-empty">
            <p class="empty-title">最近 {{ trendDays }} 天还没有数据</p>
            <p class="empty-sub">
              {{
                trendMetric === 'rate'
                  ? '先在「计划」页安排时间段，再完成番茄后查看完成率。'
                  : '完成番茄后，这里会显示每天的专注时长。'
              }}
            </p>
          </div>
        </div>

        <p class="chart-foot">
          {{
            trendMetric === 'rate'
              ? '完成率仅统计有计划的日期；实际番茄按开始时间归属到时间段。'
              : '柱状高度为每日实际专注分钟数。'
          }}
        </p>
      </section>
    </div>
  </section>
</template>

<style scoped>
.data-panel {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--panel-bg);
  border-radius: 22px;
  color: var(--ink);
  box-shadow: 0 20px 52px rgba(70, 30, 22, 0.2);
  overflow: hidden;
}

/* ------------------------------ 顶部 ------------------------------ */
.panel-head {
  flex: 0 0 auto;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 24px 14px;
  border-bottom: 1px solid var(--line);
}

.eyebrow {
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.14em;
  color: var(--ink-soft);
}

.panel-title {
  margin-top: 3px;
  font-size: 20px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.head-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-top: 1px;
}

.segmented {
  display: inline-flex;
  padding: 3px;
  border-radius: 9px;
  background: #f3ede6;
}

.segmented button {
  padding: 5px 11px;
  border-radius: 7px;
  color: var(--ink-soft);
  font-size: 11px;
  font-weight: 500;
  transition: background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}

.segmented button.active {
  background: #fff;
  color: var(--ink);
  box-shadow: 0 2px 6px rgba(90, 55, 40, 0.12);
}

.segmented.small button {
  padding: 4px 9px;
  font-size: 10.5px;
}

.date-nav {
  display: flex;
  align-items: center;
  gap: 5px;
}

.nav-arrow {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  color: var(--ink-soft);
  font-size: 16px;
  line-height: 1;
  transition: background 0.15s ease, color 0.15s ease;
}

.nav-arrow:hover {
  background: #f2ece5;
  color: var(--ink);
}

.date-input {
  padding: 5px 9px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
  color: var(--ink);
  font-size: 11.5px;
  outline: none;
}

.date-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.today-jump {
  padding: 5px 9px;
  border-radius: 8px;
  color: var(--accent-ink);
  font-size: 10.5px;
  font-weight: 600;
  transition: background 0.15s ease;
}

.today-jump:hover {
  background: var(--accent-soft);
}

/* ------------------------------ 主体 ------------------------------ */
.data-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 24px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.panel-error {
  padding: 8px 10px;
  border-radius: 9px;
  background: #fdecea;
  color: #b23a30;
  font-size: 11.5px;
  line-height: 1.5;
}

.loading-line {
  font-size: 11px;
  color: var(--ink-soft);
}

/* ------------------------------ AI 评估 ------------------------------ */
.ai-summary-card {
  flex: 0 0 auto;
  padding: 12px 15px;
  border: 1px solid #f0e2d8;
  border-radius: 14px;
  background: linear-gradient(180deg, #fdf7f2 0%, #fffdfb 100%);
}

.ai-summary-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.ai-summary-title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ai-badge {
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--accent);
  color: #fff;
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.ai-verdict {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
}

.ai-verdict.good {
  background: var(--accent-soft);
  color: var(--accent-ink);
}

.ai-verdict.partial {
  background: #fbf0d9;
  color: #9a6b1f;
}

.ai-verdict.bad {
  background: #fdecea;
  color: #b23a30;
}

.ai-refresh {
  padding: 3px 9px;
  border-radius: 6px;
  color: var(--accent-ink);
  font-size: 10.5px;
  font-weight: 600;
  transition: background 0.15s ease;
}

.ai-refresh:hover {
  background: var(--accent-soft);
}

.ai-summary-line {
  margin-top: 7px;
  font-size: 11px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.ai-summary-error {
  margin-top: 7px;
  padding: 6px 9px;
  border-radius: 7px;
  background: #fdecea;
  color: #b23a30;
  font-size: 11px;
  line-height: 1.55;
}

.ai-summary-comment {
  margin-top: 7px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--ink);
}

.ai-evidence {
  margin-top: 6px;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.ai-evidence li::marker {
  color: var(--accent);
}

.ai-summary-empty {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 7px;
  font-size: 10.5px;
  color: var(--ink-soft);
}

.ai-settings-btn {
  padding: 4px 10px;
  border-radius: 7px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 10.5px;
  font-weight: 600;
  transition: filter 0.15s ease;
}

.ai-settings-btn:hover {
  filter: brightness(0.97);
}

/* ------------------------------ KPI ------------------------------ */
.kpi-grid {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}

.kpi-card {
  padding: 14px 16px;
  border: 1px solid #f1e9e1;
  border-radius: 14px;
  background: #faf6f0;
}

.kpi-label {
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--ink-soft);
}

.kpi-value {
  margin-top: 5px;
  font-size: 23px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.kpi-value.accent {
  color: var(--accent-ink);
}

.kpi-sub {
  margin-top: 4px;
  font-size: 10.5px;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
}

.rate-track {
  margin-top: 8px;
  height: 5px;
  border-radius: 999px;
  background: #ece3da;
  overflow: hidden;
}

.rate-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--accent);
  transition: width 0.3s ease;
}

/* ------------------------------ 卡片 ------------------------------ */
.board-card {
  flex: 0 0 auto;
  padding: 14px 16px 16px;
  border: 1px solid #f1e9e1;
  border-radius: 14px;
  background: #fffdfb;
}

.card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--line);
}

.card-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
}

.card-sub {
  margin-top: 2px;
  font-size: 10.5px;
  color: var(--ink-soft);
}

/* ------------------------------ 达成列表 ------------------------------ */
.segment-list {
  display: flex;
  flex-direction: column;
}

.segment-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 2px;
  border-bottom: 1px dashed #f2ebe4;
  font-variant-numeric: tabular-nums;
}

.segment-row:last-child {
  border-bottom: none;
}

.segment-row.compact {
  padding: 6px 2px;
}

.seg-time {
  flex: 0 0 104px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink);
}

.seg-title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 12px;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.seg-title.placeholder {
  color: #b3a69c;
}

.seg-duration {
  flex: 0 0 auto;
  font-size: 10px;
  color: var(--ink-soft);
}

.seg-counts {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
}

.seg-counts.met {
  background: var(--accent-soft);
  color: var(--accent-ink);
}

.seg-counts.partial {
  background: #fbf0d9;
  color: #9a6b1f;
}

.seg-counts.unmet {
  background: #f3eee9;
  color: #9d9084;
}

.seg-counts.none {
  background: #f6f2ee;
  color: var(--ink-soft);
}

.count-sep {
  opacity: 0.45;
}

.board-hint {
  margin-top: 9px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.empty {
  min-height: 190px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 24px 20px;
  text-align: center;
}

.empty-mark {
  position: relative;
  width: 40px;
  height: 40px;
  margin-bottom: 5px;
  border-radius: 12px;
  background: var(--accent-soft);
}

.empty-mark::before {
  content: "";
  position: absolute;
  left: 10px;
  bottom: 9px;
  width: 5px;
  height: 12px;
  border-radius: 2px;
  background: var(--accent);
  opacity: 0.5;
  box-shadow: 8px -6px 0 rgba(224, 91, 79, 0.7), 16px -13px 0 rgba(224, 91, 79, 0.9);
}

.empty-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink);
}

.empty-sub {
  font-size: 11px;
  line-height: 1.6;
  color: var(--ink-soft);
}

/* ------------------------------ 周视图 ------------------------------ */
.week-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 6px;
}

.week-group {
  padding: 6px 0 8px;
  border-bottom: 1px dashed #f2ebe4;
}

.week-group:last-child {
  border-bottom: none;
}

.week-day-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 2px 2px 3px;
}

.week-day-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink);
}

.week-day-total {
  font-size: 10px;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
}

.week-empty {
  padding: 5px 2px 3px;
  font-size: 10.5px;
  color: #b3a69c;
}

/* ------------------------------ 趋势 ------------------------------ */
.trend-card {
  padding-bottom: 12px;
}

.trend-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.chart-wrap {
  padding-top: 8px;
}

.trend-svg {
  display: block;
  width: 100%;
  height: auto;
}

.axis-label,
.x-label,
.value-label {
  fill: #a89b90;
  font-size: 9px;
  font-family: var(--font-sans);
}

.value-label {
  fill: var(--ink-soft);
  font-size: 8.5px;
}

.trend-bar {
  fill: var(--accent);
  opacity: 0.82;
}

.trend-bar.focus {
  opacity: 0.72;
}

.trend-bar.empty {
  fill: #e9e1d9;
  opacity: 0.7;
}

.chart-empty {
  min-height: 170px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  text-align: center;
}

.chart-foot {
  margin-top: 6px;
  font-size: 10px;
  line-height: 1.55;
  color: var(--ink-soft);
}
</style>
