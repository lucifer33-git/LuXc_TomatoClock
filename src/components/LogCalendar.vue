<script setup>
/**
 * 番茄日历
 * - 月视图：7 列日历，有记录的日期按番茄数量分 4 级着色，无记录为灰色
 * - 年视图：参考 GitHub 贡献图的 53 周热力图，小格随日历列宽自适应，支持跨年浏览
 * - 数据来自 index.json 的全量日期索引，不限制最近 7 天
 */
import { computed, ref, watch } from 'vue'
import { formatDateCn, parseDateKey, toDateKey } from '../utils/date.js'

const props = defineProps({
  days: { type: Array, default: () => [] },
  selectedDate: { type: String, required: true },
  today: { type: String, required: true }
})

const emit = defineEmits(['select'])

const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']

const initialDate = parseDateKey(props.selectedDate) || new Date()
const view = ref('month') // month | year
const visibleYear = ref(initialDate.getFullYear())
const visibleMonth = ref(initialDate.getMonth())

/** 日期 -> 索引信息，方便日历快速查表 */
const countMap = computed(() => new Map((props.days || []).map((item) => [item.date, item])))

/** 固定档位着色：1 个 / 2 个 / 3-4 个 / 5 个以上 */
function levelFor(count) {
  if (count >= 5) return 4
  if (count >= 3) return 3
  if (count >= 2) return 2
  if (count >= 1) return 1
  return 0
}

/** 选中日期变化时，自动翻到对应年月（例如刚完成一个番茄钟） */
watch(
  () => props.selectedDate,
  (value) => {
    const date = parseDateKey(value)
    if (!date) return
    visibleYear.value = date.getFullYear()
    visibleMonth.value = date.getMonth()
  }
)

/** 月视图：固定 6 行 × 7 列，空白格保持布局稳定 */
const monthWeeks = computed(() => {
  const year = visibleYear.value
  const month = visibleMonth.value
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7 // 周一为第一列
  const totalDays = new Date(year, month + 1, 0).getDate()
  const cells = []

  for (let index = 0; index < 42; index += 1) {
    const dayNumber = index - firstWeekday + 1
    if (dayNumber < 1 || dayNumber > totalDays) {
      cells.push(null)
      continue
    }

    const date = new Date(year, month, dayNumber)
    const key = toDateKey(date)
    const info = countMap.value.get(key)
    const count = info?.count || 0

    cells.push({
      key,
      day: dayNumber,
      count,
      level: levelFor(count),
      isToday: key === props.today,
      isSelected: key === props.selectedDate,
      title: `${formatDateCn(key)} · ${count ? `${count} 个番茄` : '无记录'}`
    })
  }

  const weeks = []
  for (let index = 0; index < cells.length; index += 7) {
    weeks.push(cells.slice(index, index + 7))
  }
  return weeks
})

/** 年视图：从 1 月 1 日所在周的周一开始，到 12 月 31 日所在周的周日结束 */
const yearWeeks = computed(() => {
  const year = visibleYear.value
  const firstDay = new Date(year, 0, 1)
  const lastDay = new Date(year, 11, 31)

  const startOffset = (firstDay.getDay() + 6) % 7
  const gridStart = new Date(firstDay)
  gridStart.setDate(firstDay.getDate() - startOffset)

  const endOffset = (lastDay.getDay() + 6) % 7
  const gridEnd = new Date(lastDay)
  gridEnd.setDate(lastDay.getDate() + (6 - endOffset))

  const weeks = []
  const cursor = new Date(gridStart)

  while (cursor <= gridEnd) {
    const week = []
    for (let row = 0; row < 7; row += 1) {
      const date = new Date(cursor)
      const key = toDateKey(date)
      const inYear = date.getFullYear() === year
      const info = countMap.value.get(key)
      const count = info?.count || 0

      week.push({
        key,
        date,
        inYear,
        count,
        level: levelFor(count),
        isToday: key === props.today,
        isSelected: key === props.selectedDate,
        title: `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 · ${
          count ? `${count} 个番茄` : '无记录'
        }`
      })
      cursor.setDate(cursor.getDate() + 1)
    }
    weeks.push(week)
  }

  return weeks
})

/** 每个月 1 日所在的周列，用百分比定位，让热力图自适应日历列宽 */
const monthLabels = computed(() => {
  const weeks = yearWeeks.value
  if (!weeks.length) return []
  const gridStart = weeks[0][0].date
  const labels = []

  for (let month = 0; month < 12; month += 1) {
    const firstDay = new Date(visibleYear.value, month, 1)
    const diffDays = Math.round((firstDay.getTime() - gridStart.getTime()) / 86400000)
    const weekIndex = Math.floor(diffDays / 7)
    labels.push({
      month: month + 1,
      left: `${(weekIndex / weeks.length) * 100}%`
    })
  }
  return labels
})

const title = computed(() =>
  view.value === 'month'
    ? `${visibleYear.value}年${visibleMonth.value + 1}月`
    : `${visibleYear.value}年`
)

/** 上 / 下一月或下一年 */
function step(direction) {
  if (view.value === 'month') {
    const next = new Date(visibleYear.value, visibleMonth.value + direction, 1)
    visibleYear.value = next.getFullYear()
    visibleMonth.value = next.getMonth()
  } else {
    visibleYear.value += direction
  }
}

/** 回到今天并选中今天 */
function goToday() {
  const date = parseDateKey(props.today) || new Date()
  visibleYear.value = date.getFullYear()
  visibleMonth.value = date.getMonth()
  emit('select', props.today)
}

function selectDate(key) {
  emit('select', key)
}
</script>

<template>
  <section class="calendar">
    <!-- 工具栏：时间导航 + 月/年切换 -->
    <div class="cal-toolbar">
      <div class="nav-group">
        <button type="button" class="nav-btn" :aria-label="view === 'month' ? '上个月' : '上一年'" @click="step(-1)">
          ‹
        </button>
        <button type="button" class="cal-title" title="回到今天" @click="goToday">{{ title }}</button>
        <button type="button" class="nav-btn" :aria-label="view === 'month' ? '下个月' : '下一年'" @click="step(1)">
          ›
        </button>
      </div>

      <div class="view-toggle" role="group" aria-label="日历视图">
        <button type="button" :class="{ active: view === 'month' }" @click="view = 'month'">月</button>
        <button type="button" :class="{ active: view === 'year' }" @click="view = 'year'">年</button>
      </div>
    </div>

    <!-- 月视图 -->
    <template v-if="view === 'month'">
      <div class="week-labels" aria-hidden="true">
        <span v-for="label in WEEK_LABELS" :key="label">{{ label }}</span>
      </div>

      <div class="month-grid">
        <div v-for="(week, weekIndex) in monthWeeks" :key="weekIndex" class="cal-week">
          <template v-for="(cell, cellIndex) in week" :key="cellIndex">
            <div v-if="!cell" class="day-cell is-blank" aria-hidden="true"></div>
            <button
              v-else
              type="button"
              class="day-cell"
              :class="[
                `level-${cell.level}`,
                { 'is-today': cell.isToday, 'is-selected': cell.isSelected }
              ]"
              :data-date="cell.key"
              :data-count="cell.count"
              :title="cell.title"
              :aria-label="cell.title"
              @click="selectDate(cell.key)"
            >
              <span class="day-num">{{ cell.day }}</span>
            </button>
          </template>
        </div>
      </div>
    </template>

    <!-- 年视图（GitHub 贡献图样式） -->
    <div v-else class="year-panel">
      <div class="month-labels">
        <span
          v-for="label in monthLabels"
          :key="label.month"
          class="month-label"
          :style="{ left: label.left }"
        >
          {{ label.month }}月
        </span>
      </div>

      <div class="year-weeks">
        <div v-for="(week, weekIndex) in yearWeeks" :key="weekIndex" class="year-week">
          <button
            v-for="(cell, cellIndex) in week"
            :key="cellIndex"
            type="button"
            class="year-cell"
            :class="[
              `level-${cell.level}`,
              {
                'is-outside': !cell.inYear,
                'is-today': cell.isToday,
                'is-selected': cell.isSelected
              }
            ]"
            :disabled="!cell.inYear"
            :data-date="cell.key"
            :data-count="cell.count"
            :title="cell.title"
            :aria-label="cell.title"
            @click="selectDate(cell.key)"
          ></button>
        </div>
      </div>
    </div>

    <!-- 色阶图例 -->
    <div class="legend" aria-hidden="true">
      <span>少</span>
      <i class="legend-swatch level-0"></i>
      <i class="legend-swatch level-1"></i>
      <i class="legend-swatch level-2"></i>
      <i class="legend-swatch level-3"></i>
      <i class="legend-swatch level-4"></i>
      <span>多</span>
    </div>
  </section>
</template>

<style scoped>
.calendar {
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0;
}

/* ------------------------------ 工具栏 ------------------------------ */
.cal-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.nav-group {
  display: flex;
  align-items: center;
  gap: 1px;
}

.nav-btn {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  color: var(--ink-soft);
  font-size: 17px;
  line-height: 1;
  transition: background 0.15s ease, color 0.15s ease;
}

.nav-btn:hover {
  background: #f2ece5;
  color: var(--ink);
}

.cal-title {
  padding: 4px 8px;
  border-radius: 7px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  transition: background 0.15s ease;
}

.cal-title:hover {
  background: #f2ece5;
}

.view-toggle {
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  background: #f1ebe4;
}

.view-toggle button {
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 11px;
  color: var(--ink-soft);
  transition: background 0.15s ease, color 0.15s ease;
}

.view-toggle button.active {
  background: #fff;
  color: var(--accent-ink);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(70, 40, 30, 0.12);
}

/* ------------------------------ 月视图 ------------------------------ */
.week-labels {
  display: flex;
  gap: 6px;
  padding: 0 1px;
}

.week-labels span {
  flex: 1 1 0;
  text-align: center;
  font-size: 10.5px;
  color: var(--ink-soft);
}

.month-grid {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cal-week {
  display: flex;
  gap: 6px;
}

.day-cell {
  position: relative;
  flex: 1 1 0;
  height: 46px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  background: #f1ece6;
  color: var(--ink-soft);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
  transition: transform 0.12s ease, box-shadow 0.15s ease, filter 0.15s ease;
}

.day-cell.is-blank {
  background: transparent;
  pointer-events: none;
}

.day-cell:not(.is-blank):hover {
  transform: translateY(-1px);
  filter: brightness(0.97);
}

.day-cell.is-selected {
  box-shadow: inset 0 0 0 2px var(--accent-ink);
}

.day-cell.is-today .day-num {
  font-weight: 700;
}

.day-cell.is-today::after {
  content: "";
  position: absolute;
  bottom: 3px;
  left: 50%;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: currentColor;
  transform: translateX(-50%);
  opacity: 0.7;
}

/* 深色格子上使用白字，保证可读性 */
.day-cell.level-3 .day-num,
.day-cell.level-4 .day-num {
  color: #fff;
  font-weight: 600;
}

.day-cell.level-3.is-today::after,
.day-cell.level-4.is-today::after {
  background: #fff;
}

/* ------------------------------ 年视图 ------------------------------ */
.year-panel {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 2px 0;
}

.month-labels {
  position: relative;
  width: 100%;
  height: 14px;
}

.month-label {
  position: absolute;
  top: 0;
  font-size: 9.5px;
  color: var(--ink-soft);
  white-space: nowrap;
}

/* 53 周左右平分列宽，小格随容器自适应（约 9px） */
.year-weeks {
  display: flex;
  gap: 1.5px;
  width: 100%;
}

.year-week {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1.5px;
}

.year-cell {
  width: 100%;
  height: auto;
  aspect-ratio: 1 / 1;
  padding: 0;
  border-radius: 2px;
  background: #f1ece6;
  transition: transform 0.12s ease, box-shadow 0.15s ease;
}

.year-cell.is-outside {
  background: transparent;
  pointer-events: none;
}

.year-cell:not(.is-outside):hover {
  transform: scale(1.6);
  z-index: 2;
}

.year-cell.is-today {
  box-shadow: 0 0 0 1px rgba(44, 39, 36, 0.45);
}

.year-cell.is-selected {
  box-shadow: 0 0 0 1.5px var(--accent-ink);
  z-index: 1;
}

/* 4 级色阶：月视图与年视图共用；放在最后以覆盖单元格默认底色 */
.level-0 {
  background: #f1ece6;
}

.level-1 {
  background: color-mix(in srgb, var(--accent) 18%, #fffdf9);
}

.level-2 {
  background: color-mix(in srgb, var(--accent) 40%, #fffdf9);
}

.level-3 {
  background: color-mix(in srgb, var(--accent) 66%, #fffdf9);
}

.level-4 {
  background: var(--accent);
}

/* ------------------------------ 图例 ------------------------------ */
.legend {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  font-size: 9.5px;
  color: var(--ink-soft);
}

.legend-swatch {
  width: 10px;
  height: 10px;
  border-radius: 2.5px;
}
</style>
