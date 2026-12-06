<script setup>
/**
 * 番茄卡片
 * 一张卡对应一次完成的番茄钟：日期时间、时长档位、简介（commit message 风格）、feat 列表。
 * 点击整张卡进入详情页。
 */
import { computed } from 'vue'
import { formatMonthDayCn, formatTimeRange } from '../utils/date.js'

const props = defineProps({
  record: { type: Object, required: true }
})

const emit = defineEmits(['open'])

const summary = computed(() => props.record.summary || '未填写简介')
const dateLabel = computed(() => formatMonthDayCn(props.record.date))
const timeRange = computed(() => formatTimeRange(props.record.startedAt, props.record.endedAt))
const duration = computed(() => props.record.durationMinutes || 25)

/** 卡片上最多展示 3 条 feat，剩余数量折叠 */
const visibleFeats = computed(() => (props.record.feats || []).slice(0, 3))
const hiddenFeatCount = computed(() => Math.max(0, (props.record.feats || []).length - 3))

function openDetail() {
  emit('open', props.record)
}

/** 键盘可访问：Enter / 空格等同于点击 */
function handleKeydown(event) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    openDetail()
  }
}
</script>

<template>
  <article
    class="pomo-card"
    role="button"
    tabindex="0"
    :aria-label="`${dateLabel} ${timeRange}，${summary}，查看详情`"
    @click="openDetail"
    @keydown="handleKeydown"
  >
    <div class="card-meta">
      <span class="card-time">{{ dateLabel }} · {{ timeRange }}</span>
      <span class="card-duration">{{ duration }} 分钟</span>
    </div>

    <h3 class="card-summary">{{ summary }}</h3>

    <ul v-if="visibleFeats.length" class="feat-list">
      <li v-for="(feat, index) in visibleFeats" :key="index">
        <span class="feat-dot" aria-hidden="true"></span>
        <span class="feat-text">{{ feat }}</span>
      </li>
    </ul>

    <div v-if="hiddenFeatCount" class="feat-more">+{{ hiddenFeatCount }} 项</div>

    <span class="card-go" aria-hidden="true">详情 ›</span>
  </article>
</template>

<style scoped>
.pomo-card {
  position: relative;
  padding: 14px 16px 14px 18px;
  border: 1px solid #f0e9e1;
  border-radius: 14px;
  background: #faf6f0;
  cursor: pointer;
  transition: background 0.16s ease, border-color 0.16s ease, transform 0.16s ease,
    box-shadow 0.16s ease;
}

/* 左侧强调色竖条，弱化但能快速识别 */
.pomo-card::before {
  content: "";
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: 0;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: var(--accent);
  opacity: 0.82;
}

.pomo-card:hover {
  background: #fff;
  border-color: var(--accent);
  transform: translateY(-1px);
  box-shadow: 0 8px 20px rgba(90, 55, 40, 0.08);
}

.pomo-card:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

.card-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
}

.card-duration {
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 10px;
  font-weight: 600;
}

/* 卡片更宽后允许标题折行，最多两行，避免长简介被过早截断 */
.card-summary {
  margin-top: 6px;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
  color: var(--ink);
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  word-break: break-word;
}

.feat-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 6px;
  list-style: none;
  padding: 0;
}

.feat-list li {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-soft);
}

.feat-dot {
  flex: 0 0 4px;
  width: 4px;
  height: 4px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--accent);
  opacity: 0.7;
}

.feat-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.feat-more {
  margin-top: 3px;
  padding-left: 9px;
  font-size: 10px;
  color: var(--ink-soft);
  opacity: 0.8;
}

.card-go {
  position: absolute;
  right: 13px;
  bottom: 8px;
  font-size: 10px;
  color: var(--accent-ink);
  opacity: 0;
  transform: translateX(-3px);
  transition: opacity 0.16s ease, transform 0.16s ease;
}

.pomo-card:hover .card-go,
.pomo-card:focus-visible .card-go {
  opacity: 0.75;
  transform: translateX(0);
}
</style>
