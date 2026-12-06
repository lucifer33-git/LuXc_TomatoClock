<script setup>
/**
 * 今日记录面板（右侧奶白色卡片）
 * - 顶部：日期、今日番茄数、专注分钟、连续天数
 * - 近 7 天柱状条：数据来自主进程维护的 index.json，无需逐天读文件
 * - 明细列表：每条番茄的事项、备注、时长与完成时间，支持编辑 / 删除
 */
import { computed } from 'vue'
import { formatDateCn, formatTime, toDateKey, WEEKDAY_CN } from '../utils/date.js'

const props = defineProps({
  dateKey: { type: String, required: true },
  summary: { type: Object, required: true },
  records: { type: Array, default: () => [] },
  days: { type: Array, default: () => [] },
  error: { type: String, default: '' }
})

const emit = defineEmits(['edit', 'delete'])

/** 「12月6日 周六」 */
const dateLabel = computed(() => formatDateCn(props.dateKey))

/** 明细按完成时间倒序展示，最新记录在最上方 */
const sortedRecords = computed(() => [...props.records].reverse())

/** 最近 7 天（含今天）的番茄数量，用柱状条做快速回顾 */
const weekBars = computed(() => {
  const countMap = new Map((props.days || []).map((item) => [item.date, item]))
  const base = new Date(`${props.dateKey}T00:00:00`)
  const result = []

  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(base)
    date.setDate(base.getDate() - offset)
    const key = toDateKey(date)
    const info = countMap.get(key)
    result.push({
      key,
      weekday: WEEKDAY_CN[date.getDay()].replace('周', ''),
      count: info?.count || 0,
      isToday: key === props.dateKey,
      title: `${key} · ${info?.count || 0} 个番茄`
    })
  }

  return result
})

const maxWeekCount = computed(() => Math.max(1, ...weekBars.value.map((item) => item.count)))

const weekTotal = computed(() => weekBars.value.reduce((sum, item) => sum + item.count, 0))

/** 柱高按 7 天内最大值归一化；没有记录的日期保留一条细底座 */
function barHeight(item) {
  if (!item.count) return '4px'
  return `${Math.max(18, Math.round((item.count / maxWeekCount.value) * 100))}%`
}

function editRecord(record) {
  emit('edit', record)
}

function deleteRecord(record) {
  emit('delete', record)
}
</script>

<template>
  <aside class="log-panel">
    <!-- 日期与今日概览 -->
    <header class="panel-head">
      <div class="head-text">
        <p class="eyebrow">今日记录</p>
        <h2 class="panel-date">{{ dateLabel }}</h2>
      </div>
      <span class="today-badge">{{ summary.today.count }} 个番茄</span>
    </header>

    <div class="stats">
      <div class="stat">
        <strong>{{ summary.today.count }}</strong>
        <span>番茄</span>
      </div>
      <div class="stat">
        <strong>{{ summary.today.focusMinutes }}</strong>
        <span>专注分钟</span>
      </div>
      <div class="stat">
        <strong>{{ summary.streak }}</strong>
        <span>连续天数</span>
      </div>
    </div>

    <!-- 近 7 天柱状条 -->
    <section class="week">
      <div class="week-head">
        <span>近 7 天</span>
        <span class="week-total">{{ weekTotal }} 个</span>
      </div>
      <div class="bars">
        <div v-for="item in weekBars" :key="item.key" class="bar-col" :title="item.title">
          <div class="bar-track">
            <div class="bar" :class="{ today: item.isToday, 'is-empty': !item.count }" :style="{ height: barHeight(item) }"></div>
          </div>
          <span class="bar-label" :class="{ today: item.isToday }">{{ item.weekday }}</span>
        </div>
      </div>
    </section>

    <!-- 明细列表 -->
    <div class="list-head">
      <span>明细</span>
      <span>{{ records.length }} 条</span>
    </div>

    <div class="list-scroll">
      <p v-if="error" class="panel-error">{{ error }}</p>

      <div v-if="!records.length" class="empty">
        <div class="empty-mark" aria-hidden="true"></div>
        <p class="empty-title">今天还没有番茄记录</p>
        <p class="empty-sub">完成一个专注番茄后，在这里写下做了什么。</p>
      </div>

      <template v-else>
        <article v-for="record in sortedRecords" :key="record.id" class="record">
          <time class="record-time">{{ formatTime(record.completedAt) }}</time>

          <div class="record-main">
            <p class="record-task">{{ record.task || '未填写事项' }}</p>
            <p v-if="record.note" class="record-note">{{ record.note }}</p>
          </div>

          <span class="record-minutes">{{ record.focusMinutes }} 分钟</span>

          <div class="record-actions">
            <button type="button" class="icon-btn" title="编辑这条记录" aria-label="编辑这条记录" @click="editRecord(record)">
              <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M9.4 2.4l2.2 2.2-7 7-2.9.7.7-2.9 7-7z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" />
              </svg>
            </button>
            <button type="button" class="icon-btn danger" title="删除这条记录" aria-label="删除这条记录" @click="deleteRecord(record)">
              <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M2.4 3.6h9.2M5.4 3.6V2.4c0-.3.2-.5.5-.5h2.2c.3 0 .5.2.5.5v1.2M3.9 3.6l.5 7.1c0 .4.3.7.7.7h3.8c.4 0 .7-.3.7-.7l.5-7.1" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
          </div>
        </article>
      </template>
    </div>
  </aside>
</template>

<style scoped>
.log-panel {
  width: clamp(336px, 37vw, 404px);
  flex: 0 0 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--panel-bg);
  border-radius: 22px;
  color: var(--ink);
  box-shadow: 0 20px 52px rgba(70, 30, 22, 0.2);
  overflow: hidden;
}

/* ------------------------------ 头部概览 ------------------------------ */
.panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 22px 22px 0;
}

.eyebrow {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.14em;
  color: var(--ink-soft);
}

.panel-date {
  margin-top: 4px;
  font-size: 20px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.today-badge {
  flex: 0 0 auto;
  margin-top: 2px;
  padding: 5px 11px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}

.stats {
  display: flex;
  align-items: center;
  gap: 26px;
  padding: 16px 22px 18px;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.stat strong {
  font-size: 21px;
  font-weight: 600;
  line-height: 1.1;
  color: var(--accent-ink);
  font-variant-numeric: tabular-nums;
}

.stat span {
  font-size: 11px;
  color: var(--ink-soft);
}

/* ------------------------------ 近 7 天 ------------------------------ */
.week {
  padding: 0 22px 16px;
  border-bottom: 1px solid var(--line);
}

.week-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.week-total {
  font-variant-numeric: tabular-nums;
}

.bars {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  margin-top: 10px;
}

.bar-col {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.bar-track {
  width: 100%;
  height: 42px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.bar {
  width: 13px;
  border-radius: 7px;
  background: var(--accent);
  opacity: 0.32;
  transition: height 0.3s ease, opacity 0.2s ease;
}

.bar.today {
  opacity: 1;
}

.bar.is-empty {
  opacity: 1;
  background: var(--line);
}

.bar-label {
  font-size: 10px;
  color: var(--ink-soft);
}

.bar-label.today {
  color: var(--accent-ink);
  font-weight: 600;
}

/* ------------------------------ 明细列表 ------------------------------ */
.list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 22px 8px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.list-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 0 12px 16px;
}

.panel-error {
  margin: 4px 10px 10px;
  padding: 8px 10px;
  border-radius: 9px;
  background: #fdecea;
  color: #b23a30;
  font-size: 11.5px;
  line-height: 1.5;
}

.record {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 11px 10px;
  border-radius: 12px;
  transition: background 0.15s ease;
}

.record:hover {
  background: #f8f3ed;
}

.record-time {
  flex: 0 0 40px;
  padding-top: 1px;
  font-size: 12px;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
}

.record-main {
  flex: 1 1 auto;
  min-width: 0;
}

.record-task {
  font-size: 13.5px;
  font-weight: 500;
  line-height: 1.45;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.record-note {
  margin-top: 3px;
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}

.record-minutes {
  flex: 0 0 auto;
  margin-top: 1px;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.record-actions {
  flex: 0 0 auto;
  display: flex;
  gap: 2px;
  opacity: 0.4;
  transition: opacity 0.15s ease;
}

.record:hover .record-actions,
.record:focus-within .record-actions {
  opacity: 1;
}

.icon-btn {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: var(--ink-soft);
  transition: background 0.15s ease, color 0.15s ease;
}

.icon-btn:hover {
  background: #ece4dc;
  color: var(--ink);
}

.icon-btn.danger:hover {
  background: #fbe3e0;
  color: #c0392b;
}

/* ------------------------------ 空状态 ------------------------------ */
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 52px 28px;
  text-align: center;
}

.empty-mark {
  position: relative;
  width: 46px;
  height: 46px;
  margin-bottom: 8px;
  border-radius: 50%;
  background: var(--accent-soft);
}

.empty-mark::before {
  content: "";
  position: absolute;
  inset: 12px;
  border-radius: 50%;
  border: 2px dashed var(--accent);
  opacity: 0.55;
}

.empty-mark::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 21px;
  width: 11px;
  height: 8px;
  border-radius: 60% 40% 60% 40%;
  background: var(--accent);
  opacity: 0.6;
  transform: rotate(-20deg);
}

.empty-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.empty-sub {
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}
</style>
