<script setup>
/**
 * 长期计划面板
 * - 纯手动创建 / 编辑，不依赖 AI，没有 key 也能完整使用；
 * - 字段：标题、开始 / 结束日期、目标描述、阶段里程碑、状态；
 * - 里程碑可直接勾选完成，进度同时供数据面板与日志时间线使用；
 * - 数据保存在独立的 data/plans/long-term.json，与每日计划互不影响。
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { formatMonthDayCn } from '../utils/date.js'
import {
  LONG_TERM_STATUSES,
  createLongTermDraft,
  createMilestone,
  formatGoalParagraphs,
  formatPlanRange,
  milestoneStats,
  normalizeLongTermDraft,
  validateLongTermPlan
} from '../utils/longTerm.js'
import { useLongTermPlans } from '../composables/useLongTermPlans.js'

const props = defineProps({
  today: { type: String, required: true },
  // 记录索引变化（例如刚完成一个番茄）时刷新实际投入
  days: { type: Array, default: () => [] },
  active: { type: Boolean, default: false }
})

const { plans, loading, saving, error, load, save, remove, toggleMilestone } =
  useLongTermPlans()

const editorVisible = ref(false)
const editingId = ref('')
const form = ref(createLongTermDraft(props.today))
const formError = ref('')
const editorRef = ref(null)

const summary = computed(() => {
  const activeCount = plans.value.filter((plan) => plan.status === '进行中').length
  const doneCount = plans.value.filter((plan) => plan.status === '已完成').length
  return { total: plans.value.length, activeCount, doneCount }
})

function startCreate() {
  editingId.value = ''
  form.value = createLongTermDraft(props.today)
  formError.value = ''
  editorVisible.value = true
  nextTick(() => editorRef.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
}

function startEdit(plan) {
  editingId.value = plan.id
  form.value = normalizeLongTermDraft(plan, props.today)
  formError.value = ''
  editorVisible.value = true
  nextTick(() => editorRef.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
}

function cancelEdit() {
  editorVisible.value = false
  editingId.value = ''
  formError.value = ''
}

function addMilestone() {
  const date = form.value.startDate || props.today
  form.value.milestones.push(createMilestone(date))
}

function removeMilestone(id) {
  form.value.milestones = form.value.milestones.filter((item) => item.id !== id)
}

async function saveForm() {
  formError.value = validateLongTermPlan(form.value)
  if (formError.value) return

  const payload = {
    ...form.value,
    title: form.value.title.trim(),
    goal: form.value.goal.trim(),
    milestones: form.value.milestones.map((item) => ({
      ...item,
      description: item.description.trim()
    }))
  }
  const saved = await save(payload)
  if (!saved) {
    formError.value = error.value || '保存失败，请稍后重试'
    return
  }
  editorVisible.value = false
  editingId.value = ''
}

async function deletePlan(plan) {
  if (saving.value) return
  if (!window.confirm(`确定删除长期计划「${plan.title}」吗？`)) return
  await remove(plan.id)
}

function progressOf(plan) {
  return milestoneStats(plan)
}

/** 目标描述按句子 / 分号适度分段，避免整段密文字挤在一起 */
function goalParagraphs(goal) {
  return formatGoalParagraphs(goal)
}

/* ------------------------------ 实际番茄投入 ------------------------------ */
const investment = ref({})

async function loadInvestment() {
  if (!window.tomato?.plans?.longTermInvestment) return
  try {
    const data = await window.tomato.plans.longTermInvestment()
    investment.value = data && typeof data === 'object' ? data : {}
  } catch {
    // 投入统计失败不影响计划本身的展示与编辑
    investment.value = {}
  }
}

/** 整个计划累计的实际番茄数 */
function planInvestCount(plan) {
  const total = Number(investment.value?.[plan?.id]?.total)
  return Number.isFinite(total) && total > 0 ? total : 0
}

/** 单个里程碑累计的实际番茄数 */
function milestoneInvestCount(plan, milestone) {
  const count = Number(investment.value?.[plan?.id]?.milestones?.[milestone?.id])
  return Number.isFinite(count) && count > 0 ? count : 0
}

function statusClass(status) {
  if (status === '已完成') return 'done'
  if (status === '已放弃') return 'dropped'
  return 'active'
}

function isCurrentToday(plan) {
  return (
    plan.status === '进行中' &&
    plan.startDate <= props.today &&
    plan.endDate >= props.today
  )
}

onMounted(() => {
  load()
  loadInvestment()
})

// 从其它页面切回计划页时重新读取，保证在别处修改后立即同步
watch(
  () => props.active,
  (active) => {
    if (!active) return
    load()
    loadInvestment()
  }
)

// 新增 / 删除番茄后记录索引会变化，此时投入统计也需要刷新
watch(
  () => props.days,
  () => {
    if (props.active) loadInvestment()
  }
)

defineExpose({
  reload: () => {
    load()
    loadInvestment()
  }
})
</script>

<template>
  <div class="lt-panel">
    <div class="lt-toolbar">
      <div class="lt-summary">
        <span><strong>{{ summary.total }}</strong> 个计划</span>
        <span class="dot" aria-hidden="true"></span>
        <span>进行中 <strong>{{ summary.activeCount }}</strong></span>
        <span class="dot" aria-hidden="true"></span>
        <span>已完成 <strong>{{ summary.doneCount }}</strong></span>
        <span v-if="saving" class="saving">保存中…</span>
      </div>
      <button v-if="!editorVisible" type="button" class="btn-primary" @click="startCreate">
        新建长期计划
      </button>
    </div>

    <p v-if="error" class="panel-error">{{ error }}</p>

    <!-- 新建 / 编辑表单 -->
    <section v-if="editorVisible" ref="editorRef" class="lt-editor">
      <header class="editor-head">
        <h3>{{ editingId ? '编辑长期计划' : '新建长期计划' }}</h3>
        <span class="editor-hint">无需 AI，手动填写即可</span>
      </header>

      <div class="field-grid">
        <label class="field wide">
          <span>标题</span>
          <input
            v-model="form.title"
            type="text"
            maxlength="120"
            placeholder="例如：两个月内学完计算机网络"
          />
        </label>
        <label class="field">
          <span>开始日期</span>
          <input v-model="form.startDate" type="date" />
        </label>
        <label class="field">
          <span>结束日期</span>
          <input v-model="form.endDate" type="date" />
        </label>
        <label class="field">
          <span>状态</span>
          <select v-model="form.status">
            <option v-for="status in LONG_TERM_STATUSES" :key="status" :value="status">
              {{ status }}
            </option>
          </select>
        </label>
      </div>

      <label class="field">
        <span>目标描述</span>
        <textarea
          v-model="form.goal"
          rows="3"
          maxlength="2000"
          placeholder="描述最终目标、衡量标准或每周投入安排"
        ></textarea>
      </label>

      <div class="milestone-editor">
        <div class="milestone-head">
          <span>阶段里程碑</span>
          <button type="button" class="btn-text primary" @click="addMilestone">
            + 添加里程碑
          </button>
        </div>
        <p v-if="!form.milestones.length" class="muted">
          可以添加「月底做完实验」「每周完成两章」等节点，保存后会显示在日志时间线上。
        </p>
        <div v-for="milestone in form.milestones" :key="milestone.id" class="milestone-row">
          <input v-model="milestone.date" type="date" class="milestone-date-input" />
          <input
            v-model="milestone.description"
            type="text"
            maxlength="200"
            class="milestone-desc-input"
            placeholder="里程碑描述"
          />
          <button type="button" class="btn-text danger" @click="removeMilestone(milestone.id)">
            删除
          </button>
        </div>
      </div>

      <p v-if="formError" class="form-error">{{ formError }}</p>

      <footer class="editor-actions">
        <button type="button" class="btn-text" :disabled="saving" @click="cancelEdit">
          取消
        </button>
        <button type="button" class="btn-primary" :disabled="saving" @click="saveForm">
          {{ saving ? '保存中…' : '保存计划' }}
        </button>
      </footer>
    </section>

    <p v-if="loading && !plans.length" class="loading-line">读取长期计划…</p>

    <div v-if="!loading && !plans.length && !editorVisible" class="empty">
      <div class="empty-mark" aria-hidden="true"></div>
      <p class="empty-title">还没有长期计划</p>
      <p class="empty-sub">
        用长期计划记录跨天目标、阶段里程碑和整体进度；AI 未配置也可以直接手动创建。
      </p>
    </div>

    <div class="lt-list">
      <article
        v-for="plan in plans"
        :key="plan.id"
        class="lt-card"
        :class="statusClass(plan.status)"
      >
        <header class="lt-card-head">
          <div class="lt-title-wrap">
            <h3 class="lt-title">{{ plan.title }}</h3>
            <span class="status-chip" :class="statusClass(plan.status)">{{ plan.status }}</span>
            <span v-if="isCurrentToday(plan)" class="today-chip">今天</span>
          </div>
          <div class="lt-actions">
            <button type="button" class="btn-text" @click="startEdit(plan)">编辑</button>
            <button type="button" class="btn-text danger" @click="deletePlan(plan)">删除</button>
          </div>
        </header>

        <p class="lt-meta">
          {{ formatPlanRange(plan) }}
          <span class="meta-sep">·</span>
          里程碑 {{ progressOf(plan).done }}/{{ progressOf(plan).total }}
          <template v-if="planInvestCount(plan)">
            <span class="meta-sep">·</span>
            已投入 {{ planInvestCount(plan) }} 个番茄
          </template>
        </p>

        <div v-if="plan.goal" class="lt-goal">
          <p v-for="(paragraph, index) in goalParagraphs(plan.goal)" :key="index">
            {{ paragraph }}
          </p>
        </div>

        <div class="lt-progress" aria-hidden="true">
          <span class="lt-progress-fill" :style="{ width: `${progressOf(plan).percent}%` }"></span>
        </div>

        <ul v-if="plan.milestones?.length" class="lt-milestones">
          <li
            v-for="milestone in plan.milestones"
            :key="milestone.id"
            :class="{ done: milestone.done }"
          >
            <label>
              <input
                type="checkbox"
                :checked="milestone.done"
                :disabled="saving"
                @change="toggleMilestone(plan, milestone.id)"
              />
              <span class="milestone-date-label">{{ formatMonthDayCn(milestone.date) }}</span>
              <span class="milestone-desc-label">{{ milestone.description }}</span>
              <span
                v-if="milestoneInvestCount(plan, milestone)"
                class="milestone-invest-label"
              >
                已投入 {{ milestoneInvestCount(plan, milestone) }} 个番茄
              </span>
            </label>
          </li>
        </ul>
        <p v-else class="muted">还没有阶段里程碑，可在编辑中添加。</p>
      </article>
    </div>
  </div>
</template>

<style scoped>
.lt-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.lt-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 2px;
}

.lt-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
}

.lt-summary strong {
  color: var(--ink);
  font-weight: 600;
}

.dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: #d8cdc3;
}

.saving {
  margin-left: 4px;
  font-size: 10.5px;
}

.btn-primary {
  flex: 0 0 auto;
  padding: 8px 14px;
  border-radius: 9px;
  background: var(--accent);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  transition: filter 0.15s ease, transform 0.12s ease;
}

.btn-primary:hover:not(:disabled) {
  filter: brightness(1.06);
}

.btn-primary:active:not(:disabled) {
  transform: scale(0.98);
}

.btn-primary:disabled {
  opacity: 0.6;
  cursor: default;
}

/* ------------------------------ 表单 ------------------------------ */
.lt-editor {
  padding: 13px 14px 12px;
  border: 1px solid var(--accent);
  border-radius: 13px;
  background: #fff;
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.editor-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.editor-head h3 {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.editor-hint {
  font-size: 10px;
  color: var(--ink-soft);
}

.field-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 8px;
}

.field.wide {
  grid-column: span 3;
}

.field > span {
  font-size: 10px;
  font-weight: 600;
  color: var(--ink-soft);
  letter-spacing: 0.04em;
}

.field input,
.field select,
.field textarea,
.milestone-date-input,
.milestone-desc-input {
  width: 100%;
  padding: 7px 9px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
  color: var(--ink);
  font-size: 12px;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.field textarea {
  resize: vertical;
  min-height: 58px;
  line-height: 1.6;
}

.field input:focus,
.field select:focus,
.field textarea:focus,
.milestone-date-input:focus,
.milestone-desc-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.milestone-editor {
  padding-top: 2px;
}

.milestone-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 5px;
  font-size: 10px;
  font-weight: 600;
  color: var(--ink-soft);
}

.milestone-row {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 6px;
}

.milestone-date-input {
  flex: 0 0 130px;
}

.milestone-desc-input {
  flex: 1 1 auto;
  min-width: 100px;
}

.muted {
  font-size: 10.5px;
  line-height: 1.6;
  color: #a89b90;
}

.form-error {
  margin-top: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  background: #fdecea;
  color: #b23a30;
  font-size: 11px;
  line-height: 1.5;
}

.editor-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 8px;
}

/* ------------------------------ 列表 ------------------------------ */
.lt-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.lt-card {
  padding: 12px 14px;
  border: 1px solid #f1e9e1;
  border-left: 3px solid var(--accent);
  border-radius: 12px;
  background: #fffdfb;
}

.lt-card.done {
  border-left-color: #2f9e76;
}

.lt-card.dropped {
  border-left-color: #b3a69c;
  opacity: 0.78;
}

.lt-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.lt-title-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  min-width: 0;
}

.lt-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1.4;
}

.status-chip {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 600;
}

.status-chip.active {
  background: var(--accent-soft);
  color: var(--accent-ink);
}

.status-chip.done {
  background: #e1f5ec;
  color: #1d6b50;
}

.status-chip.dropped {
  background: #f1ece7;
  color: #8d8076;
}

.today-chip {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--accent);
  color: #fff;
  font-size: 9.5px;
  font-weight: 600;
}

.lt-actions {
  flex: 0 0 auto;
  display: flex;
  gap: 2px;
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

.lt-meta {
  margin-top: 3px;
  font-size: 10.5px;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
}

.meta-sep {
  margin: 0 4px;
  color: #d8cdc3;
}

.lt-goal {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 6px;
  font-size: 11.5px;
  line-height: 1.75;
  color: #6c5f56;
}

.lt-goal p {
  margin: 0;
  overflow-wrap: anywhere;
  word-break: break-word;
  white-space: pre-wrap;
}

.lt-progress {
  height: 5px;
  margin-top: 8px;
  border-radius: 999px;
  background: #f2ece5;
  overflow: hidden;
}

.lt-progress-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width 0.25s ease;
}

.lt-card.done .lt-progress-fill {
  background: #2f9e76;
}

.lt-milestones {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 8px 0 0;
  padding: 7px 0 0;
  border-top: 1px dashed #f1e9e1;
  /* 全局 reset 只清掉了 padding，默认圆点仍会露在卡片外 */
  list-style: none;
}

.lt-milestones li {
  list-style: none;
}

.lt-milestones li label {
  display: flex;
  align-items: baseline;
  gap: 7px;
  font-size: 11px;
  line-height: 1.55;
  color: var(--ink);
  cursor: pointer;
}

.lt-milestones input {
  flex: 0 0 auto;
  accent-color: var(--accent);
}

.milestone-date-label {
  flex: 0 0 auto;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
}

.milestone-desc-label {
  min-width: 0;
  word-break: break-word;
}

.milestone-invest-label {
  flex: 0 0 auto;
  margin-left: auto;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 9.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.lt-milestones li.done .milestone-desc-label {
  color: #a89b90;
  text-decoration: line-through;
}

.loading-line {
  padding: 16px 4px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.panel-error {
  padding: 8px 10px;
  border-radius: 9px;
  background: #fdecea;
  color: #b23a30;
  font-size: 11.5px;
  line-height: 1.5;
}

.empty {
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
  top: 10px;
  left: 9px;
  width: 24px;
  height: 18px;
  border-radius: 5px;
  border: 2px solid var(--accent);
  opacity: 0.55;
}

.empty-mark::after {
  content: "";
  position: absolute;
  top: 16px;
  left: 14px;
  width: 14px;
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

@media (max-width: 1100px) {
  .field-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .field.wide {
    grid-column: span 2;
  }
}
</style>
