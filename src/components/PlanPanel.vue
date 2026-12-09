<script setup>
/**
 * 计划页
 * - 按天安排时间段：开始 / 结束时间、可选标题，可增删改、上下移动；
 * - 预计番茄数按当前 25 / 30 分钟档位自动估算，也可以手动填写；
 * - 每天数据独立保存在 data/plans/YYYY-MM-DD.json，不做模板与重复；
 * - 今天的时间段只做「已过 / 进行中 / 待开始」的轻量提示。
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { formatFullDateCn, formatMonthDayCn, todayKey } from '../utils/date.js'
import {
  formatMinutes,
  isAutoEstimate,
  planDuration,
  planStatus,
  resolvePlannedPomodoros,
  timeToMinutes
} from '../utils/plans.js'
import { usePlans } from '../composables/usePlans.js'
import { aiConfigLabel, aiSourceLabel, getAiStatus, unwrapAi } from '../utils/ai.js'
import {
  LONG_TERM_STATUSES,
  createMilestone,
  decodeAssociation,
  encodeAssociation,
  normalizeLongTermDraft,
  validateLongTermPlan
} from '../utils/longTerm.js'
import LongTermPlanPanel from './LongTermPlanPanel.vue'

const props = defineProps({
  focusMinutes: { type: Number, default: 25 },
  today: { type: String, default: todayKey() },
  // 记录索引：新增番茄后让长期计划卡片刷新实际投入
  days: { type: Array, default: () => [] },
  // 从设置页返回时重新读取 AI 状态，避免仍显示「未配置」
  active: { type: Boolean, default: false }
})

const emit = defineEmits(['open-settings'])

function goSettings() {
  emit('open-settings')
}

const {
  selectedDate,
  items,
  loading,
  saving,
  error,
  selectDate,
  addItem,
  updateItem,
  removeItem,
  replaceItems,
  moveItem,
  setEstimate
} = usePlans()

/* ------------------------------ 每日 / 长期分层 ------------------------------ */
const layer = ref('daily') // daily | long-term
const longTermPanel = ref(null)

function switchLayer(next) {
  if (!['daily', 'long-term'].includes(next) || layer.value === next) return
  layer.value = next
  if (next === 'long-term') nextTick(() => longTermPanel.value?.reload())
  if (next === 'daily') loadLongTermPlans()
}

/* ------------------------------ AI 解析计划 ------------------------------ */
const aiStatus = ref(null)
const aiText = ref('')
const aiDraft = ref(null)
const aiParsing = ref(false)
const aiSaving = ref(false)
const aiError = ref('')
const aiPreviewError = ref('')
const aiTicket = ref(0)

async function loadAiStatus() {
  try {
    aiStatus.value = await getAiStatus()
  } catch (error) {
    aiStatus.value = { configured: false, message: error?.message || 'AI 状态读取失败' }
  }
}

/** 生成带前端 id 的每日草稿，便于预览列表使用 v-for */
function buildDailyDraft(data) {
  const stamp = Date.now().toString(36)
  return {
    date: data?.date || selectedDate.value,
    note: data?.note || '',
    items: (Array.isArray(data?.items) ? data.items : []).map((item, index) => ({
      ...item,
      id: `plan-ai-${stamp}-${index}-${Math.random().toString(36).slice(2, 6)}`
    }))
  }
}

/**
 * 自然语言 → 每日 / 长期计划草稿。
 * AI 会同时返回两种解释，只生成预览，不直接写盘。
 */
async function parsePlanWithAi() {
  aiError.value = ''
  aiPreviewError.value = ''
  const text = aiText.value.trim()
  if (!text) {
    aiError.value = '请先输入当天安排或长期目标'
    return
  }
  if (!aiStatus.value?.configured) {
    aiError.value = aiStatus.value?.message || 'AI 未配置'
    return
  }

  const ticket = (aiTicket.value += 1)
  aiParsing.value = true
  try {
    const data = unwrapAi(
      await window.tomato.ai.parsePlan({
        text,
        date: selectedDate.value,
        focusMinutes: props.focusMinutes
      })
    )
    if (ticket !== aiTicket.value) return

    const daily = buildDailyDraft(data?.daily || data)
    const longTerm = normalizeLongTermDraft(data?.longTerm, selectedDate.value)
    // AI 判断为长期计划，但标题为空时用原话兜底，保证预览可继续编辑
    if (!longTerm.title) longTerm.title = text.slice(0, 120)
    if (!longTerm.goal) longTerm.goal = text

    aiDraft.value = {
      kind: data?.kind === 'long-term' ? 'long-term' : 'daily',
      daily,
      longTerm,
      note: data?.note || ''
    }
  } catch (error) {
    if (ticket === aiTicket.value) aiError.value = error?.message || 'AI 解析失败，请稍后重试'
  } finally {
    if (ticket === aiTicket.value) aiParsing.value = false
  }
}

function switchAiKind(kind) {
  if (!aiDraft.value || !['daily', 'long-term'].includes(kind)) return
  aiDraft.value.kind = kind
  aiPreviewError.value = ''
}

function addAiMilestone() {
  if (!aiDraft.value) return
  aiDraft.value.longTerm.milestones.push(createMilestone(aiDraft.value.longTerm.startDate))
}

function removeAiMilestone(id) {
  if (!aiDraft.value) return
  aiDraft.value.longTerm.milestones = aiDraft.value.longTerm.milestones.filter(
    (item) => item.id !== id
  )
}

const aiPreviewHint = computed(() => {
  if (!aiDraft.value) return ''
  if (aiDraft.value.kind === 'daily') {
    return aiDraft.value.daily.items.length
      ? ''
      : '没有解析出具体时间段，可以改判为长期计划，或取消后手动添加时间段。'
  }
  return validateLongTermPlan(aiDraft.value.longTerm)
})

const canConfirmAi = computed(() => {
  if (!aiDraft.value) return false
  if (aiDraft.value.kind === 'daily') return aiDraft.value.daily.items.length > 0
  return !validateLongTermPlan(aiDraft.value.longTerm)
})

/** 确认后写入对应的存储：每日计划整体替换，长期计划新建一条 */
async function confirmAiDraft() {
  if (!aiDraft.value || !canConfirmAi.value || aiSaving.value) return
  aiPreviewError.value = ''

  if (aiDraft.value.kind === 'daily') {
    // 转成普通对象再走 IPC，避免 Vue 响应式代理无法被结构化克隆
    const items = aiDraft.value.daily.items.map((item) => ({ ...item }))
    await replaceItems(items)
    layer.value = 'daily'
    aiDraft.value = null
    aiText.value = ''
    return
  }

  aiSaving.value = true
  try {
    // 同理：深拷贝去掉响应式代理，主进程才能正常接收
    const payload = JSON.parse(JSON.stringify(aiDraft.value.longTerm))
    await window.tomato.plans.saveLongTerm(payload)
    aiDraft.value = null
    aiText.value = ''
    layer.value = 'long-term'
    await nextTick()
    await longTermPanel.value?.reload()
    await loadLongTermPlans()
  } catch (error) {
    aiPreviewError.value = error?.message || '保存长期计划失败'
  } finally {
    aiSaving.value = false
  }
}

function cancelAiDraft() {
  aiDraft.value = null
  aiError.value = ''
  aiPreviewError.value = ''
}

/* ------------------------------ 日期切换 ------------------------------ */
const dateLabel = computed(() => formatFullDateCn(selectedDate.value))

function shiftDate(days) {
  const date = new Date(`${selectedDate.value}T00:00:00`)
  date.setDate(date.getDate() + days)
  selectDate(
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
      date.getDate()
    ).padStart(2, '0')}`
  )
}

function onDateInput(event) {
  const value = event.target.value
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) selectDate(value)
}

/* ------------------------------ 新增表单 ------------------------------ */
function toTime(minutes) {
  const safe = Math.min(23 * 60 + 59, Math.max(0, Math.round(minutes)))
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`
}

/** 默认从下一个半点开始，避免总是手动调整 */
function defaultStartMinutes() {
  const now = new Date()
  const current = now.getHours() * 60 + now.getMinutes()
  const rounded = Math.ceil((current + 5) / 30) * 30
  return rounded >= 24 * 60 ? 9 * 60 : rounded
}

const initialStart = defaultStartMinutes()
const form = ref({
  start: toTime(initialStart),
  end: toTime(initialStart + 30),
  title: '',
  longTermPlanId: '',
  longTermMilestoneId: ''
})
const formError = ref('')

const formEstimate = computed(() => {
  const start = timeToMinutes(form.value.start)
  const end = timeToMinutes(form.value.end)
  if (start === null || end === null || end <= start) return 0
  return Math.max(1, Math.ceil((end - start) / props.focusMinutes))
})

function resetForm(nextStart) {
  const startMin = nextStart ?? defaultStartMinutes()
  form.value = {
    start: toTime(startMin),
    end: toTime(Math.min(23 * 60 + 59, startMin + 30)),
    title: '',
    longTermPlanId: '',
    longTermMilestoneId: ''
  }
}

function validateRange(start, end) {
  const startMinutes = timeToMinutes(start)
  const endMinutes = timeToMinutes(end)
  if (startMinutes === null || endMinutes === null) return '请填写有效的开始和结束时间'
  if (endMinutes <= startMinutes) return '结束时间需要晚于开始时间'
  return ''
}

function submitAdd() {
  formError.value = validateRange(form.value.start, form.value.end)
  if (formError.value) return

  addItem({
    start: form.value.start,
    end: form.value.end,
    title: form.value.title.trim(),
    plannedPomodoros: null,
    longTermPlanId: form.value.longTermPlanId,
    longTermMilestoneId: form.value.longTermMilestoneId
  })

  // 连续添加时，下一段默认接在上一段后面；临近午夜则回到上午
  const nextStart = timeToMinutes(form.value.end)
  resetForm(nextStart !== null && nextStart < 23 * 60 + 30 ? nextStart : 9 * 60)
}

/* ------------------------------ 行内编辑 ------------------------------ */
const editingId = ref('')
const editForm = ref({
  start: '',
  end: '',
  title: '',
  longTermPlanId: '',
  longTermMilestoneId: ''
})
const editError = ref('')

function startEdit(item) {
  editingId.value = item.id
  editError.value = ''
  editForm.value = {
    start: item.start,
    end: item.end,
    title: item.title || '',
    longTermPlanId: item.longTermPlanId || '',
    longTermMilestoneId: item.longTermMilestoneId || ''
  }
}

function cancelEdit() {
  editingId.value = ''
  editError.value = ''
}

function saveEdit(item) {
  editError.value = validateRange(editForm.value.start, editForm.value.end)
  if (editError.value) return
  updateItem(item.id, {
    start: editForm.value.start,
    end: editForm.value.end,
    title: editForm.value.title.trim(),
    longTermPlanId: editForm.value.longTermPlanId,
    longTermMilestoneId: editForm.value.longTermMilestoneId
  })
  editingId.value = ''
}

/* ------------------------------ 长期计划关联 ------------------------------ */
const longTermPlans = ref([])

async function loadLongTermPlans() {
  if (!window.tomato?.plans?.listLongTerm) return
  try {
    const list = await window.tomato.plans.listLongTerm()
    longTermPlans.value = Array.isArray(list) ? list : []
  } catch {
    longTermPlans.value = []
  }
}

/** 只提供进行中的计划；正在关联的计划即使已完成也保留，避免下拉值突然消失 */
const associationPlans = computed(() => {
  const referenced = new Set(
    [form.value.longTermPlanId, editForm.value.longTermPlanId].filter(Boolean)
  )
  return longTermPlans.value.filter(
    (plan) => plan.status === '进行中' || referenced.has(plan.id)
  )
})

/** 单个下拉编码「仅计划 / 计划 + 里程碑」，保持交互足够轻 */
const formAssociation = computed({
  get: () => encodeAssociation(form.value.longTermPlanId, form.value.longTermMilestoneId),
  set: (value) => {
    form.value = { ...form.value, ...decodeAssociation(value) }
  }
})

const editAssociation = computed({
  get: () => encodeAssociation(editForm.value.longTermPlanId, editForm.value.longTermMilestoneId),
  set: (value) => {
    editForm.value = { ...editForm.value, ...decodeAssociation(value) }
  }
})

function clearFormAssociation() {
  form.value = { ...form.value, longTermPlanId: '', longTermMilestoneId: '' }
}

function clearEditAssociation() {
  editForm.value = { ...editForm.value, longTermPlanId: '', longTermMilestoneId: '' }
}

/** 阅读态展示关联文案；计划被删除时给出明确提示 */
function associationInfo(item) {
  if (!item?.longTermPlanId) return null
  const plan = longTermPlans.value.find((entry) => entry.id === item.longTermPlanId)
  if (!plan) return { text: '关联的长期计划已删除' }
  const milestone = item.longTermMilestoneId
    ? (plan.milestones || []).find((entry) => entry.id === item.longTermMilestoneId)
    : null
  const text = milestone
    ? `${plan.title} · ${formatMonthDayCn(milestone.date)} ${milestone.description}`
    : `${plan.title} · 计划整体`
  return { text }
}

function onEstimateChange(item, event) {
  const value = event.target.value
  setEstimate(item.id, value === '' ? null : value)
}

/** 时间段状态：只在今天显示，其它日期不额外制造状态 */
function statusOf(item) {
  if (selectedDate.value !== props.today) return ''
  return planStatus(item, selectedDate.value, props.today)
}

const STATUS_LABEL = { past: '已过', active: '进行中', upcoming: '待开始' }

/* ------------------------------ 汇总信息 ------------------------------ */
const totalMinutes = computed(() =>
  items.value.reduce((sum, item) => sum + planDuration(item), 0)
)
const totalPomodoros = computed(() =>
  items.value.reduce((sum, item) => sum + resolvePlannedPomodoros(item, props.focusMinutes), 0)
)
const hasAutoEstimate = computed(() => items.value.some((item) => isAutoEstimate(item)))

watch(selectedDate, () => {
  editingId.value = ''
  formError.value = ''
  editError.value = ''
  aiTicket.value += 1
  aiDraft.value = null
  aiError.value = ''
  aiPreviewError.value = ''
})

onMounted(() => {
  selectDate(selectedDate.value)
  loadAiStatus()
  loadLongTermPlans()
})

// 切回计划页时刷新 AI 状态：用户在设置页刚保存过配置也能立刻生效
watch(
  () => props.active,
  (active) => {
    if (!active) return
    loadAiStatus()
    loadLongTermPlans()
    if (layer.value === 'long-term') longTermPanel.value?.reload()
  }
)
</script>

<template>
  <section class="plan-panel">
    <header class="panel-head">
      <div class="head-text">
        <p class="eyebrow">计划</p>
        <h2 class="panel-title">{{ layer === 'daily' ? dateLabel : '长期计划' }}</h2>
      </div>

      <div class="head-actions">
        <div class="layer-switch" role="group" aria-label="计划层级">
          <button
            type="button"
            :class="{ active: layer === 'daily' }"
            @click="switchLayer('daily')"
          >
            每日计划
          </button>
          <button
            type="button"
            :class="{ active: layer === 'long-term' }"
            @click="switchLayer('long-term')"
          >
            长期计划
          </button>
        </div>

        <div v-if="layer === 'daily'" class="date-nav">
          <button type="button" class="nav-arrow" aria-label="前一天" @click="shiftDate(-1)">‹</button>
          <input type="date" class="date-input" :value="selectedDate" @change="onDateInput" />
          <button type="button" class="nav-arrow" aria-label="后一天" @click="shiftDate(1)">›</button>
          <button
            v-if="selectedDate !== today"
            type="button"
            class="today-jump"
            @click="selectDate(today)"
          >
            回到今天
          </button>
        </div>
      </div>
    </header>

    <div class="plan-body">
      <!-- AI 自然语言解析：先预览，确认后才写入 -->
      <section class="ai-plan">
        <div class="ai-plan-head">
          <span class="ai-badge">AI 解析</span>
          <span v-if="aiStatus?.configured" class="ai-state configured">
            已配置 · {{ aiSourceLabel(aiStatus) }}<template v-if="aiStatus.model">
              · {{ aiStatus.model }}</template
            >
          </span>
          <span v-else class="ai-state">未配置</span>
        </div>

        <textarea
          v-model="aiText"
          class="ai-textarea"
          rows="2"
          maxlength="2000"
          placeholder="描述当天安排或长期目标，例如：上午 9 点到 10 点写方案；或「两个月内学完计算机网络，每周完成两章，月底做完实验」"
        ></textarea>

        <div class="ai-plan-actions">
          <span class="ai-hint">AI 会自动判断单日安排或跨天目标，确认后才会写入</span>
          <button
            type="button"
            class="btn-ai"
            :disabled="aiParsing || !aiStatus?.configured"
            @click="parsePlanWithAi"
          >
            {{ aiParsing ? '解析中…' : 'AI 解析' }}
          </button>
        </div>

        <div v-if="!aiStatus?.configured" class="ai-unconfigured">
          <button type="button" class="ai-settings-btn" @click="goSettings">
            未配置，去设置
          </button>
          <span v-if="aiStatus?.configPath" class="ai-config-path">
            配置文件：{{ aiConfigLabel(aiStatus) }}（字段：apiKey / baseUrl / model）
          </span>
        </div>
        <p v-if="aiError" class="form-error">{{ aiError }}</p>
      </section>

      <!-- 解析结果预览：可手动改判每日 / 长期 -->
      <section v-if="aiDraft" class="ai-preview">
        <header class="ai-preview-head">
          <div>
            <p class="ai-preview-title">
              解析结果 · {{ aiDraft.kind === 'long-term' ? '长期计划' : aiDraft.daily.date }}
            </p>
            <p class="ai-preview-sub">
              {{
                aiDraft.kind === 'long-term'
                  ? '确认后新建一条长期计划'
                  : `共 ${aiDraft.daily.items.length} 段，确认后将替换当天现有计划`
              }}
            </p>
          </div>
          <div class="ai-kind-switch" role="group" aria-label="解析类型">
            <button
              type="button"
              :class="{ active: aiDraft.kind === 'daily' }"
              @click="switchAiKind('daily')"
            >
              每日计划
            </button>
            <button
              type="button"
              :class="{ active: aiDraft.kind === 'long-term' }"
              @click="switchAiKind('long-term')"
            >
              长期计划
            </button>
          </div>
        </header>

        <!-- 每日计划预览 -->
        <template v-if="aiDraft.kind === 'daily'">
          <div v-if="aiDraft.daily.items.length" class="ai-preview-list">
            <div v-for="item in aiDraft.daily.items" :key="item.id" class="ai-preview-row">
              <span class="ai-preview-time">{{ item.start }} – {{ item.end }}</span>
              <span class="ai-preview-name" :class="{ placeholder: !item.title }">
                {{ item.title || '未命名时间段' }}
              </span>
              <span class="ai-preview-count">预计 {{ item.plannedPomodoros }} 个</span>
            </div>
          </div>
          <p v-else class="ai-preview-empty">这段描述没有解析出具体时间段。</p>
          <p v-if="aiDraft.daily.note" class="ai-preview-note">{{ aiDraft.daily.note }}</p>
        </template>

        <!-- 长期计划预览 / 手动调整 -->
        <div v-else class="ai-lt-grid">
          <label class="ai-lt-field wide">
            <span>标题</span>
            <input v-model="aiDraft.longTerm.title" type="text" maxlength="120" />
          </label>
          <label class="ai-lt-field">
            <span>开始日期</span>
            <input v-model="aiDraft.longTerm.startDate" type="date" />
          </label>
          <label class="ai-lt-field">
            <span>结束日期</span>
            <input v-model="aiDraft.longTerm.endDate" type="date" />
          </label>
          <label class="ai-lt-field">
            <span>状态</span>
            <select v-model="aiDraft.longTerm.status">
              <option v-for="status in LONG_TERM_STATUSES" :key="status" :value="status">
                {{ status }}
              </option>
            </select>
          </label>
          <label class="ai-lt-field wide">
            <span>目标描述</span>
            <textarea v-model="aiDraft.longTerm.goal" rows="2" maxlength="2000"></textarea>
          </label>

          <div class="ai-lt-milestones wide">
            <div class="ai-lt-milestones-head">
              <span>阶段里程碑</span>
              <button type="button" class="btn-text primary" @click="addAiMilestone">
                + 添加
              </button>
            </div>
            <div
              v-for="milestone in aiDraft.longTerm.milestones"
              :key="milestone.id"
              class="ai-lt-milestone-row"
            >
              <input v-model="milestone.date" type="date" />
              <input
                v-model="milestone.description"
                type="text"
                maxlength="200"
                placeholder="里程碑描述"
              />
              <button type="button" class="btn-text danger" @click="removeAiMilestone(milestone.id)">
                删除
              </button>
            </div>
            <p v-if="!aiDraft.longTerm.milestones.length" class="ai-preview-empty">
              还没有阶段里程碑，可以添加后再确认。
            </p>
          </div>
        </div>

        <p v-if="aiPreviewHint" class="form-error">{{ aiPreviewHint }}</p>
        <p v-if="aiPreviewError" class="form-error">{{ aiPreviewError }}</p>

        <footer class="ai-preview-actions">
          <button type="button" class="btn-text" @click="cancelAiDraft">取消</button>
          <button
            type="button"
            class="btn-ai"
            :disabled="!canConfirmAi || aiSaving"
            @click="confirmAiDraft"
          >
            {{ aiSaving ? '保存中…' : '确认写入' }}
          </button>
        </footer>
      </section>

      <!-- 每日计划层 -->
      <div v-show="layer === 'daily'" class="daily-layer">
        <div class="plan-summary">
          <span class="summary-item"><strong>{{ items.length }}</strong> 段</span>
          <span class="summary-dot" aria-hidden="true"></span>
          <span class="summary-item">共 <strong>{{ formatMinutes(totalMinutes) }}</strong></span>
          <span class="summary-dot" aria-hidden="true"></span>
          <span class="summary-item">预计 <strong>{{ totalPomodoros }}</strong> 个番茄</span>
          <span v-if="hasAutoEstimate" class="summary-hint">
            按当前 {{ focusMinutes }} 分钟档位估算
          </span>
          <span v-if="saving" class="summary-saving">保存中…</span>
        </div>

      <form class="add-bar" @submit.prevent="submitAdd">
        <div class="time-fields">
          <label class="time-field">
            <span>开始</span>
            <input v-model="form.start" type="time" required @keydown.enter.prevent="submitAdd" />
          </label>
          <span class="time-sep">–</span>
          <label class="time-field">
            <span>结束</span>
            <input v-model="form.end" type="time" required @keydown.enter.prevent="submitAdd" />
          </label>
        </div>
        <input
          v-model="form.title"
          type="text"
          class="title-input"
          maxlength="120"
          placeholder="事项标题（可留空）"
          @keydown.enter.prevent="submitAdd"
        />
        <div class="assoc-field">
          <select
            v-model="formAssociation"
            class="assoc-select"
            aria-label="关联长期计划或里程碑"
            :title="associationPlans.length ? '' : '还没有进行中的长期计划'"
          >
            <option value="">不关联长期计划</option>
            <template v-for="plan in associationPlans" :key="plan.id">
              <option :value="plan.id">{{ plan.title }}（仅计划）</option>
              <option
                v-for="milestone in plan.milestones"
                :key="milestone.id"
                :value="`${plan.id}::${milestone.id}`"
              >
                {{ plan.title }} · {{ formatMonthDayCn(milestone.date) }}
                {{ milestone.description }}
              </option>
            </template>
          </select>
          <button
            v-if="form.longTermPlanId"
            type="button"
            class="assoc-clear"
            @click="clearFormAssociation"
          >
            清空
          </button>
        </div>
        <span class="add-estimate">预计 {{ formEstimate }} 个</span>
        <button type="submit" class="btn-add">添加时间段</button>
      </form>
      <p v-if="formError" class="form-error">{{ formError }}</p>

      <p v-if="error" class="panel-error">{{ error }}</p>

      <div class="plan-list">
        <p v-if="loading && !items.length" class="loading-line">读取中…</p>

        <div v-if="!loading && !items.length" class="empty">
          <div class="empty-mark" aria-hidden="true"></div>
          <p class="empty-title">这一天还没有安排</p>
          <p class="empty-sub">填一个时间段开始规划；计划只属于这一天，不会自动重复。</p>
        </div>

        <article
          v-for="(item, index) in items"
          :key="item.id"
          class="plan-row"
          :class="{ editing: editingId === item.id }"
        >
          <!-- 编辑态 -->
          <template v-if="editingId === item.id">
            <div class="edit-line">
              <input v-model="editForm.start" type="time" class="edit-time" />
              <span class="time-sep">–</span>
              <input v-model="editForm.end" type="time" class="edit-time" />
              <input
                v-model="editForm.title"
                type="text"
                class="edit-title"
                maxlength="120"
                placeholder="事项标题（可留空）"
                @keydown.enter.prevent="saveEdit(item)"
              />
              <div class="assoc-field">
                <select
                  v-model="editAssociation"
                  class="assoc-select"
                  aria-label="关联长期计划或里程碑"
                >
                  <option value="">不关联长期计划</option>
                  <template v-for="plan in associationPlans" :key="plan.id">
                    <option :value="plan.id">{{ plan.title }}（仅计划）</option>
                    <option
                      v-for="milestone in plan.milestones"
                      :key="milestone.id"
                      :value="`${plan.id}::${milestone.id}`"
                    >
                      {{ plan.title }} · {{ formatMonthDayCn(milestone.date) }}
                      {{ milestone.description }}
                    </option>
                  </template>
                </select>
                <button
                  v-if="editForm.longTermPlanId"
                  type="button"
                  class="assoc-clear"
                  @click="clearEditAssociation"
                >
                  清空
                </button>
              </div>
              <button type="button" class="btn-text primary" @click="saveEdit(item)">保存</button>
              <button type="button" class="btn-text" @click="cancelEdit">取消</button>
            </div>
            <p v-if="editError" class="form-error inline">{{ editError }}</p>
          </template>

          <!-- 阅读态 -->
          <template v-else>
            <div class="row-time">
              <span class="time-text">{{ item.start }} – {{ item.end }}</span>
              <span class="duration-text">{{ formatMinutes(planDuration(item)) }}</span>
            </div>

            <div class="row-main">
              <span class="row-title" :class="{ placeholder: !item.title }">
                {{ item.title || '未命名时间段' }}
              </span>
              <span
                v-if="associationInfo(item)"
                class="link-chip"
                :title="associationInfo(item).text"
              >
                {{ associationInfo(item).text }}
              </span>
              <span v-if="statusOf(item)" class="status-chip" :class="statusOf(item)">
                {{ STATUS_LABEL[statusOf(item)] }}
              </span>
            </div>

            <div class="row-estimate">
              <span class="estimate-label">预计</span>
              <input
                class="estimate-input"
                type="number"
                min="1"
                max="24"
                :value="item.plannedPomodoros ?? ''"
                :placeholder="String(resolvePlannedPomodoros(item, focusMinutes))"
                aria-label="预计番茄数"
                @change="onEstimateChange(item, $event)"
              />
              <span class="estimate-unit">个</span>
              <span v-if="isAutoEstimate(item)" class="auto-tag">自动</span>
            </div>

            <div class="row-actions">
              <button
                type="button"
                class="icon-btn"
                :disabled="index === 0"
                aria-label="上移"
                @click="moveItem(item.id, -1)"
              >
                ↑
              </button>
              <button
                type="button"
                class="icon-btn"
                :disabled="index === items.length - 1"
                aria-label="下移"
                @click="moveItem(item.id, 1)"
              >
                ↓
              </button>
              <button type="button" class="btn-text" @click="startEdit(item)">编辑</button>
              <button type="button" class="btn-text danger" @click="removeItem(item.id)">删除</button>
            </div>
          </template>
        </article>
      </div>
      </div>

      <!-- 长期计划层：纯手动创建 / 编辑，不依赖 AI -->
      <LongTermPlanPanel
        v-show="layer === 'long-term'"
        ref="longTermPanel"
        :today="today"
        :days="days"
        :active="active && layer === 'long-term'"
      />
    </div>
  </section>
</template>

<style scoped>
.plan-panel {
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

.head-actions {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 7px;
}

.layer-switch,
.ai-kind-switch {
  display: inline-flex;
  padding: 2px;
  border-radius: 9px;
  background: #f2ece5;
}

.layer-switch button,
.ai-kind-switch button {
  padding: 4px 10px;
  border-radius: 7px;
  color: var(--ink-soft);
  font-size: 10.5px;
  font-weight: 600;
  transition: background 0.15s ease, color 0.15s ease;
}

.layer-switch button.active,
.ai-kind-switch button.active {
  background: #fff;
  color: var(--accent-ink);
  box-shadow: 0 1px 4px rgba(90, 55, 40, 0.1);
}

.daily-layer {
  display: flex;
  flex-direction: column;
}

.date-nav {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 2px;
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
  padding: 5px 10px;
  border-radius: 8px;
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 600;
  transition: background 0.15s ease;
}

.today-jump:hover {
  background: var(--accent-soft);
}

/* ------------------------------ 主体 ------------------------------ */
.plan-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 14px 24px 18px;
  overflow-y: auto;
}

.plan-summary {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  padding-bottom: 12px;
  font-size: 11.5px;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
}

.summary-item strong {
  color: var(--ink);
  font-weight: 600;
}

.summary-dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: #d8cdc3;
}

.summary-hint {
  margin-left: 2px;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 10px;
  font-weight: 600;
}

.summary-saving {
  margin-left: auto;
  font-size: 10.5px;
}

/* ------------------------------ AI 解析 ------------------------------ */
.ai-plan {
  flex: 0 0 auto;
  margin-bottom: 10px;
  padding: 11px 12px 10px;
  border: 1px solid #f0e2d8;
  border-radius: 13px;
  background: #fdf7f2;
}

.ai-plan-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 7px;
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

.ai-state {
  font-size: 10px;
  color: #a89b90;
}

.ai-state.configured {
  color: var(--accent-ink);
}

.ai-textarea {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: #fff;
  color: var(--ink);
  font-size: 12px;
  line-height: 1.6;
  outline: none;
  resize: vertical;
  min-height: 58px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.ai-textarea:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.ai-plan-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 7px;
}

.ai-hint {
  font-size: 10px;
  color: var(--ink-soft);
}

.btn-ai {
  flex: 0 0 auto;
  padding: 7px 14px;
  border-radius: 8px;
  background: var(--accent);
  color: #fff;
  font-size: 11.5px;
  font-weight: 600;
  transition: filter 0.15s ease, transform 0.12s ease;
}

.btn-ai:hover:not(:disabled) {
  filter: brightness(1.06);
}

.btn-ai:active:not(:disabled) {
  transform: scale(0.98);
}

.btn-ai:disabled {
  opacity: 0.6;
  cursor: default;
}

.ai-unconfigured {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 7px;
  padding: 6px 9px;
  border-radius: 7px;
  background: #f6f0ea;
  color: var(--ink-soft);
  font-size: 10px;
  line-height: 1.6;
  word-break: break-all;
}

.ai-settings-btn {
  flex: 0 0 auto;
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

.ai-config-path {
  display: block;
  margin-top: 2px;
  color: #a89b90;
}

.ai-preview {
  flex: 0 0 auto;
  margin-bottom: 10px;
  padding: 11px 13px 10px;
  border: 1px solid var(--accent);
  border-radius: 13px;
  background: #fff;
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.ai-preview-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 8px;
  border-bottom: 1px dashed #f0e2d8;
}

.ai-preview-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink);
}

.ai-preview-sub {
  margin-top: 2px;
  font-size: 10px;
  color: var(--ink-soft);
}

.ai-preview-note {
  font-size: 10px;
  line-height: 1.5;
  color: #a89b90;
  text-align: right;
}

.ai-preview-list {
  display: flex;
  flex-direction: column;
}

.ai-preview-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px dashed #f5ede6;
  font-variant-numeric: tabular-nums;
}

.ai-preview-row:last-child {
  border-bottom: none;
}

.ai-preview-time {
  flex: 0 0 104px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink);
}

.ai-preview-name {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 11.5px;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai-preview-name.placeholder {
  color: #b3a69c;
}

.ai-preview-count {
  flex: 0 0 auto;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 10px;
  font-weight: 600;
}

.ai-preview-empty {
  padding: 8px 2px;
  font-size: 11px;
  line-height: 1.6;
  color: #a89b90;
}

.ai-lt-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  padding: 9px 0 2px;
}

.ai-lt-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ai-lt-field.wide {
  grid-column: span 3;
}

.ai-lt-field > span {
  font-size: 10px;
  font-weight: 600;
  color: var(--ink-soft);
}

.ai-lt-field input,
.ai-lt-field select,
.ai-lt-field textarea,
.ai-lt-milestone-row input {
  width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: #fff;
  color: var(--ink);
  font-size: 11.5px;
  outline: none;
}

.ai-lt-field textarea {
  resize: vertical;
  line-height: 1.55;
}

.ai-lt-field input:focus,
.ai-lt-field select:focus,
.ai-lt-field textarea:focus,
.ai-lt-milestone-row input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.ai-lt-milestones {
  padding-top: 2px;
}

.ai-lt-milestones-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 5px;
  font-size: 10px;
  font-weight: 600;
  color: var(--ink-soft);
}

.ai-lt-milestone-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 5px;
}

.ai-lt-milestone-row input[type="date"] {
  flex: 0 0 130px;
}

.ai-lt-milestone-row input[type="text"] {
  flex: 1 1 auto;
  min-width: 100px;
}

.ai-preview-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 6px;
}

/* ------------------------------ 新增表单 ------------------------------ */
.add-bar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid #f0e7de;
  border-radius: 13px;
  background: #faf6f0;
}

.time-fields {
  display: flex;
  align-items: center;
  gap: 6px;
}

.time-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.time-field span {
  font-size: 9.5px;
  color: var(--ink-soft);
  letter-spacing: 0.06em;
}

.time-field input,
.edit-time,
.edit-title,
.title-input {
  padding: 7px 9px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: #fff;
  color: var(--ink);
  font-size: 12px;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
  font-variant-numeric: tabular-nums;
}

.time-field input:focus,
.edit-time:focus,
.edit-title:focus,
.title-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.time-sep {
  color: var(--ink-soft);
  font-size: 12px;
  margin-top: 12px;
}

.title-input {
  flex: 1 1 160px;
  min-width: 120px;
}

/* 关联长期计划：一个下拉 + 清空，保持轻量 */
.assoc-field {
  flex: 0 1 auto;
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 240px;
}

.assoc-select {
  min-width: 0;
  max-width: 205px;
  padding: 7px 8px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
  color: var(--ink);
  font-size: 11px;
  outline: none;
  text-overflow: ellipsis;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.assoc-select:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.assoc-clear {
  flex: 0 0 auto;
  padding: 4px 6px;
  border-radius: 6px;
  color: var(--ink-soft);
  font-size: 10px;
  transition: background 0.15s ease, color 0.15s ease;
}

.assoc-clear:hover {
  background: #f2ece5;
  color: var(--ink);
}

.add-estimate {
  flex: 0 0 auto;
  font-size: 10.5px;
  color: var(--ink-soft);
  white-space: nowrap;
}

.btn-add {
  flex: 0 0 auto;
  padding: 8px 14px;
  border-radius: 9px;
  background: var(--accent);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  transition: filter 0.15s ease, transform 0.12s ease;
}

.btn-add:hover {
  filter: brightness(1.06);
}

.btn-add:active {
  transform: scale(0.98);
}

.form-error {
  margin-top: 7px;
  padding: 6px 10px;
  border-radius: 8px;
  background: #fdecea;
  color: #b23a30;
  font-size: 11px;
  line-height: 1.5;
}

.form-error.inline {
  margin: 6px 0 0;
}

.panel-error {
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 9px;
  background: #fdecea;
  color: #b23a30;
  font-size: 11.5px;
  line-height: 1.5;
}

/* ------------------------------ 列表 ------------------------------ */
.plan-list {
  flex: 1 1 auto;
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.plan-row {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 11px 14px;
  border: 1px solid #f1e9e1;
  border-radius: 12px;
  background: #fffdfb;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.plan-row:hover {
  border-color: #e7dbd1;
  box-shadow: 0 6px 18px rgba(90, 55, 40, 0.06);
}

.plan-row.editing {
  align-items: flex-start;
  flex-direction: column;
  gap: 4px;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.row-time {
  flex: 0 0 128px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-variant-numeric: tabular-nums;
}

.time-text {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.duration-text {
  font-size: 10px;
  color: var(--ink-soft);
}

.row-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}

.row-title {
  font-size: 13px;
  line-height: 1.5;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-title.placeholder {
  color: #b3a69c;
}

.link-chip {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 260px;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 9.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-chip {
  flex: 0 0 auto;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 600;
}

.status-chip.active {
  background: var(--accent);
  color: #fff;
}

.status-chip.upcoming {
  background: var(--accent-soft);
  color: var(--accent-ink);
}

.status-chip.past {
  background: #f1ece7;
  color: #a89b90;
}

.row-estimate {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  color: var(--ink-soft);
}

.estimate-input {
  width: 38px;
  padding: 4px 4px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: #fff;
  color: var(--ink);
  font-size: 11.5px;
  text-align: center;
  outline: none;
  font-variant-numeric: tabular-nums;
  user-select: text;
}

.estimate-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

.estimate-unit {
  font-size: 10px;
}

.auto-tag {
  margin-left: 1px;
  padding: 1px 5px;
  border-radius: 4px;
  background: #f4eee8;
  color: #a1958a;
  font-size: 9px;
}

.row-actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 3px;
}

.icon-btn {
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: var(--ink-soft);
  font-size: 12px;
  transition: background 0.15s ease, color 0.15s ease;
}

.icon-btn:hover:not(:disabled) {
  background: #f2ece5;
  color: var(--ink);
}

.icon-btn:disabled {
  opacity: 0.3;
  cursor: default;
}

.btn-text {
  padding: 4px 7px;
  border-radius: 6px;
  color: var(--ink-soft);
  font-size: 10.5px;
  transition: background 0.15s ease, color 0.15s ease;
}

.btn-text:hover {
  background: #f2ece5;
  color: var(--ink);
}

.btn-text.primary {
  color: var(--accent-ink);
  font-weight: 600;
}

.btn-text.primary:hover {
  background: var(--accent-soft);
}

.btn-text.danger:hover {
  background: #fdecea;
  color: #b23a30;
}

/* ------------------------------ 编辑态 ------------------------------ */
.edit-line {
  width: 100%;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
}

.edit-time {
  width: 92px;
}

.edit-title {
  flex: 1 1 auto;
  min-width: 100px;
}

/* ------------------------------ 空状态 ------------------------------ */
.loading-line {
  padding: 16px 4px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.empty {
  flex: 1 1 auto;
  min-height: 220px;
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
  border-radius: 12px;
  background: var(--accent-soft);
}

.empty-mark::before {
  content: "";
  position: absolute;
  top: 9px;
  left: 11px;
  width: 20px;
  height: 24px;
  border-radius: 5px;
  border: 2px solid var(--accent);
  opacity: 0.55;
}

.empty-mark::after {
  content: "";
  position: absolute;
  top: 15px;
  left: 16px;
  width: 10px;
  height: 2px;
  border-radius: 2px;
  background: var(--accent);
  opacity: 0.7;
  box-shadow: 0 5px 0 rgba(224, 91, 79, 0.55);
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
