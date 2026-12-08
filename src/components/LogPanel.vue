<script setup>
/**
 * 日志主面板
 * - 顶部：累计数据与今日 / 连续天数概览
 * - 左侧：月 / 年番茄日历，有记录的日期着色
 * - 右侧：选中日期的番茄卡片网格，点击卡片打开右侧详情抽屉
 *
 * 日志改为整块主区域后，日历与卡片都有了更宽裕的阅读空间。
 */
import { computed, onMounted, ref, watch } from 'vue'
import LogCalendar from './LogCalendar.vue'
import PomodoroCard from './PomodoroCard.vue'
import LongTermTimeline from './LongTermTimeline.vue'
import { formatFullDateCn } from '../utils/date.js'

const props = defineProps({
  today: { type: String, required: true },
  selectedDate: { type: String, required: true },
  summary: { type: Object, required: true },
  records: { type: Array, default: () => [] },
  days: { type: Array, default: () => [] },
  error: { type: String, default: '' },
  active: { type: Boolean, default: false }
})

const emit = defineEmits(['select-date', 'open-record'])

/* ------------------------------ 长期计划时间线 ------------------------------ */
const longTermPlans = ref([])
const longTermLoading = ref(false)
let longTermTicket = 0

async function loadLongTerm() {
  if (!window.tomato?.plans?.listLongTerm) return
  const ticket = (longTermTicket += 1)
  longTermLoading.value = true
  try {
    const list = await window.tomato.plans.listLongTerm()
    if (ticket === longTermTicket) longTermPlans.value = Array.isArray(list) ? list : []
  } catch {
    // 时间线读取失败不影响日志主体，保持上一次数据即可
  } finally {
    if (ticket === longTermTicket) longTermLoading.value = false
  }
}

onMounted(loadLongTerm)

// 从计划页创建 / 编辑后切回日志页时刷新
watch(
  () => props.active,
  (active) => {
    if (active) loadLongTerm()
  }
)

const selectedDateLabel = computed(() => formatFullDateCn(props.selectedDate))

/** 当天累计专注分钟 */
const selectedMinutes = computed(() =>
  props.records.reduce((sum, item) => sum + (Number(item.durationMinutes) || 0), 0)
)

/** 卡片按完成时间倒序，最新完成的最靠前 */
const sortedRecords = computed(() => [...props.records].reverse())

const isTodaySelected = computed(() => props.selectedDate === props.today)

function selectDate(date) {
  emit('select-date', date)
}

function openRecord(record) {
  emit('open-record', record)
}
</script>

<template>
  <section class="log-panel">
    <!-- 顶部概览 -->
    <header class="panel-head">
      <div class="head-text">
        <p class="eyebrow">番茄日志</p>
        <h2 class="panel-title">专注记录</h2>
      </div>
      <div class="head-side">
        <span class="total-badge">累计 {{ summary.totalCount }} 个</span>
        <p class="stat-line">
          今日 {{ summary.today.count }} 个 · 连续 {{ summary.streak }} 天 · 累计专注
          {{ summary.totalFocusMinutes }} 分钟
        </p>
      </div>
    </header>

    <!-- 长期计划时间线：没有计划时只显示一条轻量空状态 -->
    <LongTermTimeline :plans="longTermPlans" :today="today" :loading="longTermLoading" />

    <div class="log-body">
      <!-- 左侧日历 -->
      <div class="calendar-col">
        <LogCalendar
          :days="days"
          :selected-date="selectedDate"
          :today="today"
          @select="selectDate"
        />
      </div>

      <!-- 右侧当天卡片 -->
      <div class="cards-col">
        <div class="day-head">
          <div class="day-title-wrap">
            <h3 class="day-title">{{ selectedDateLabel }}</h3>
            <p class="day-sub">
              {{ records.length }} 个番茄 · {{ selectedMinutes }} 分钟
              <span v-if="isTodaySelected" class="today-tag">今天</span>
            </p>
          </div>
          <button v-if="!isTodaySelected" type="button" class="today-jump" @click="selectDate(today)">
            回到今天
          </button>
        </div>

        <div class="card-scroll">
          <p v-if="error" class="panel-error">{{ error }}</p>

          <div v-if="!records.length" class="empty">
            <div class="empty-mark" aria-hidden="true"></div>
            <p class="empty-title">这一天没有番茄钟</p>
            <p class="empty-sub">点击日历中有颜色的日期查看记录，或开始一个专注。</p>
          </div>

          <div v-else class="card-grid">
            <PomodoroCard
              v-for="record in sortedRecords"
              :key="record.id"
              :record="record"
              @open="openRecord"
            />
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.log-panel {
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

/* ------------------------------ 顶部概览 ------------------------------ */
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

.head-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
  padding-top: 1px;
}

.total-badge {
  flex: 0 0 auto;
  padding: 5px 11px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.stat-line {
  font-size: 10.5px;
  color: var(--ink-soft);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

/* ------------------------------ 左右分栏 ------------------------------ */
.log-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  gap: 18px;
  padding: 16px 20px 18px;
}

.calendar-col {
  flex: 0 0 58%;
  min-width: 0;
  /* 窗口放大后日历不再无限拉伸，多余空间留给右侧卡片 */
  max-width: 620px;
  display: flex;
  flex-direction: column;
  padding: 15px 18px;
  border: 1px solid #f2ece5;
  border-radius: 16px;
  background: #faf6f0;
}

.cards-col {
  flex: 1 1 0;
  min-width: 280px;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

/* ------------------------------ 选中日期 ------------------------------ */
.day-head {
  flex: 0 0 auto;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 1px 2px 11px;
  border-bottom: 1px solid var(--line);
}

.day-title {
  font-size: 15.5px;
  font-weight: 600;
  color: var(--ink);
}

.day-sub {
  margin-top: 3px;
  font-size: 11px;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
}

.today-tag {
  display: inline-block;
  margin-left: 5px;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 9.5px;
  font-weight: 600;
}

.today-jump {
  flex: 0 0 auto;
  margin-top: 1px;
  padding: 4px 9px;
  border-radius: 7px;
  color: var(--accent-ink);
  font-size: 10.5px;
  font-weight: 600;
  transition: background 0.15s ease;
}

.today-jump:hover {
  background: var(--accent-soft);
}

/* ------------------------------ 卡片网格 ------------------------------ */
.card-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 2px 4px;
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 12px;
  align-content: start;
}

.panel-error {
  margin: 0 0 10px;
  padding: 8px 10px;
  border-radius: 9px;
  background: #fdecea;
  color: #b23a30;
  font-size: 11.5px;
  line-height: 1.5;
}

/* ------------------------------ 空状态 ------------------------------ */
.empty {
  height: 100%;
  min-height: 240px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 28px 26px;
  text-align: center;
}

.empty-mark {
  position: relative;
  width: 42px;
  height: 42px;
  margin-bottom: 6px;
  border-radius: 50%;
  background: var(--accent-soft);
}

.empty-mark::before {
  content: "";
  position: absolute;
  inset: 11px;
  border-radius: 50%;
  border: 2px dashed var(--accent);
  opacity: 0.55;
}

.empty-mark::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 19px;
  width: 10px;
  height: 7px;
  border-radius: 60% 40% 60% 40%;
  background: var(--accent);
  opacity: 0.6;
  transform: rotate(-20deg);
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
</style>
