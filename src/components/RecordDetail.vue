<script setup>
/**
 * 番茄详情页
 * - 展示一次番茄钟的完整信息：日期、起止时间、时长、简介、feat 列表
 * - 详细记录使用 Markdown 渲染（marked + DOMPurify）
 * - 支持编辑简介、feat 列表与 Markdown，并保存回本地文件
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import MarkdownView from './MarkdownView.vue'
import { formatFullDateCn, formatTimeRange } from '../utils/date.js'
import {
  handleImageDrop,
  handleImagePaste,
  insertMarkdown,
  pickAndInsertImage
} from '../utils/assets.js'
import { getAiStatus, unwrapAi } from '../utils/ai.js'

const props = defineProps({
  visible: { type: Boolean, default: false },
  record: { type: Object, default: null },
  saving: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'save', 'remove', 'open-settings'])

function openSettings() {
  emit('open-settings')
}

const editing = ref(false)
const tab = ref('edit') // edit | preview
const formSummary = ref('')
const formFeats = ref('')
const formDetail = ref('')
const summaryInput = ref(null)
const detailEditor = ref(null)
const assetError = ref('')
let assetErrorTimer = null

/* ------------------------------ AI 复盘 ------------------------------ */
const aiStatus = ref(null)
const aiAnalysis = ref(null)
const aiLoading = ref(false)
const aiError = ref('')
let aiTicket = 0

const FORMULA_SNIPPET = '$$\nE = mc^2\n$$'
const FLOW_SNIPPET =
  '```mermaid\nflowchart TD\n  A[开始] --> B{判断}\n  B -->|是| C[完成]\n  B -->|否| D[调整]\n```'
const MINDMAP_SNIPPET = '```markmap\n# 中心主题\n## 分支一\n- 要点\n## 分支二\n- 要点\n```'

function setAssetError(message) {
  assetError.value = message
  if (assetErrorTimer) clearTimeout(assetErrorTimer)
  assetErrorTimer = setTimeout(() => {
    assetError.value = ''
  }, 4000)
}

function insertSnippet(snippet) {
  insertMarkdown(detailEditor.value, snippet)
}

async function chooseImage() {
  try {
    await pickAndInsertImage(detailEditor.value)
  } catch (error) {
    setAssetError(error?.message || '图片插入失败')
  }
}

async function onPasteImage(event) {
  await handleImagePaste(event, detailEditor.value, setAssetError)
}

async function onDropImage(event) {
  await handleImageDrop(event, detailEditor.value, setAssetError)
}

function onDragOver(event) {
  if (Array.from(event.dataTransfer?.types || []).includes('Files')) event.preventDefault()
}

const dateLabel = computed(() => (props.record ? formatFullDateCn(props.record.date) : ''))
const timeRange = computed(() =>
  props.record ? formatTimeRange(props.record.startedAt, props.record.endedAt) : ''
)
const duration = computed(() => props.record?.durationMinutes || 25)
const summary = computed(() => props.record?.summary || '未填写简介')
const feats = computed(() => props.record?.feats || [])

/** 打开详情时读取已保存的复盘；没有则隐式触发一次 AI 生成 */
async function loadAiAnalysis() {
  const record = props.record
  if (!props.visible || !record || !window.tomato?.ai) return

  const ticket = (aiTicket += 1)
  aiError.value = ''
  aiAnalysis.value = null
  aiLoading.value = false

  try {
    const status = await getAiStatus()
    if (ticket !== aiTicket) return
    aiStatus.value = status
    if (!status.configured) return

    const existing = unwrapAi(
      await window.tomato.ai.getAnalysis({ date: record.date, id: record.id })
    )
    if (ticket !== aiTicket) return
    if (existing) {
      aiAnalysis.value = existing
      return
    }
    if (!record.summary && !(record.feats || []).length) return
    await generateAiAnalysis(ticket)
  } catch (error) {
    if (ticket === aiTicket) aiError.value = error?.message || '读取 AI 复盘失败'
  }
}

async function generateAiAnalysis(ticket) {
  const record = props.record
  if (!record || !aiStatus.value?.configured) return
  const currentTicket = ticket || (aiTicket += 1)
  aiLoading.value = true
  aiError.value = ''
  try {
    const result = unwrapAi(
      await window.tomato.ai.analyzeRecord({ date: record.date, id: record.id })
    )
    if (currentTicket === aiTicket && props.record?.id === record.id) {
      aiAnalysis.value = result
    }
  } catch (error) {
    if (currentTicket === aiTicket) aiError.value = error?.message || 'AI 复盘失败'
  } finally {
    if (currentTicket === aiTicket) aiLoading.value = false
  }
}

function regenerateAi() {
  if (!props.record) return
  const ticket = (aiTicket += 1)
  aiAnalysis.value = null
  aiError.value = ''
  generateAiAnalysis(ticket)
}

/** 复盘结论对应的颜色 */
function alignmentClass(value) {
  if (value === '符合') return 'good'
  if (value === '部分符合') return 'partial'
  if (value === '偏离') return 'bad'
  return 'none'
}

/** 打开详情或保存成功后，重置表单并回到阅读模式 */
watch(
  () => [props.visible, props.record],
  ([visible]) => {
    if (!visible || !props.record) {
      // 关闭时丢弃仍在进行的 AI 结果，避免重新打开旧记录时串数据
      aiTicket += 1
      aiLoading.value = false
      return
    }
    formSummary.value = props.record.summary || ''
    formFeats.value = (props.record.feats || []).join('\n')
    formDetail.value = props.record.detailMarkdown || ''
    editing.value = false
    tab.value = 'edit'
    assetError.value = ''
    loadAiAnalysis()
  },
  { immediate: true }
)

function startEdit() {
  if (!props.record || props.saving) return
  formSummary.value = props.record.summary || ''
  formFeats.value = (props.record.feats || []).join('\n')
  formDetail.value = props.record.detailMarkdown || ''
  tab.value = 'edit'
  editing.value = true
  nextTick(() => summaryInput.value?.focus())
}

function cancelEdit() {
  if (props.saving) return
  editing.value = false
}

function close() {
  if (props.saving) return
  emit('close')
}

/** 提交编辑：feat 按行拆分，Markdown 原样保存 */
function submit() {
  if (props.saving) return
  const featsList = formFeats.value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean)

  emit('save', {
    summary: formSummary.value.trim(),
    feats: featsList,
    detailMarkdown: formDetail.value
  })
}

function removeRecord() {
  if (props.saving) return
  emit('remove')
}

/** 点击遮罩关闭；编辑中避免误触丢失内容 */
function handleMaskClick() {
  if (editing.value || props.saving) return
  close()
}

/** Esc：编辑中先退出编辑，阅读模式则关闭详情 */
function handleKeydown(event) {
  if (!props.visible) return
  if (event.key === 'Escape') {
    event.preventDefault()
    if (editing.value) cancelEdit()
    else close()
  }
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
  if (assetErrorTimer) clearTimeout(assetErrorTimer)
})
</script>

<template>
  <Transition name="detail">
    <div v-if="visible && record" class="detail-mask" @mousedown.self="handleMaskClick">
      <section class="detail-card" role="dialog" aria-modal="true" aria-label="番茄详情">
        <!-- 顶部：返回 / 日期时间 / 关闭 -->
        <header class="detail-head">
          <button type="button" class="back-btn" @click="close">‹ 返回</button>
          <div class="head-meta">
            <span class="detail-date">{{ dateLabel }}</span>
            <span class="meta-sep">·</span>
            <span class="detail-time">{{ timeRange }}</span>
            <span class="duration-chip">{{ duration }} 分钟</span>
          </div>
          <button type="button" class="close-btn" aria-label="关闭详情" @click="close">✕</button>
        </header>

        <div class="detail-body">
          <!-- 阅读模式 -->
          <template v-if="!editing">
            <p class="eyebrow">POMODORO DETAIL</p>
            <h2 class="detail-title">{{ summary }}</h2>

            <section v-if="feats.length" class="detail-section">
              <h3 class="section-title">Feat 列表</h3>
              <ul class="detail-feats">
                <li v-for="(feat, index) in feats" :key="index">
                  <span class="feat-dot" aria-hidden="true"></span>
                  <span>{{ feat }}</span>
                </li>
              </ul>
            </section>

            <section class="detail-section">
              <h3 class="section-title">详细记录</h3>
              <MarkdownView v-if="record.detailMarkdown" :content="record.detailMarkdown" />
              <p v-else class="md-empty">还没有详细记录，点击「编辑详情」补充 Markdown。</p>
            </section>

            <!-- 隐式 AI 复盘：打开详情自动读取或生成 -->
            <section class="detail-section ai-review">
              <div class="ai-review-head">
                <h3 class="section-title">AI 复盘</h3>
                <button
                  v-if="aiStatus?.configured && (aiAnalysis || aiError)"
                  type="button"
                  class="ai-refresh"
                  :disabled="aiLoading"
                  @click="regenerateAi"
                >
                  {{ aiLoading ? '复盘中…' : '重新复盘' }}
                </button>
              </div>

              <p v-if="aiLoading" class="ai-review-loading">AI 正在阅读这次番茄的简介与 feat…</p>
              <p v-else-if="aiError" class="ai-review-error">{{ aiError }}</p>

              <template v-else-if="aiAnalysis">
                <div v-if="aiAnalysis.knowledge?.length" class="ai-knowledge">
                  <span
                    v-for="(point, index) in aiAnalysis.knowledge"
                    :key="index"
                    class="ai-knowledge-chip"
                  >
                    {{ point }}
                  </span>
                </div>
                <p class="ai-alignment-line">
                  <span class="ai-alignment" :class="alignmentClass(aiAnalysis.alignment)">
                    {{ aiAnalysis.alignment }}
                  </span>
                  <span class="ai-alignment-reason">{{ aiAnalysis.reason }}</span>
                </p>
                <p v-if="aiAnalysis.comment" class="ai-comment">{{ aiAnalysis.comment }}</p>
              </template>

              <p v-else-if="!aiStatus?.configured" class="ai-review-muted">
                <button type="button" class="ai-settings-btn" @click="openSettings">
                  未配置，去设置
                </button>
                <span>配置后打开详情会自动生成复盘；时间投入、feat 与 Markdown 记录不受影响。</span>
              </p>
              <p v-else class="ai-review-muted">
                这次番茄还没有简介或 feat，补充后会自动生成复盘。
              </p>
            </section>
          </template>

          <!-- 编辑模式 -->
          <template v-else>
            <p class="eyebrow">EDITING</p>
            <h2 class="detail-title">编辑记录</h2>

            <label class="field">
              <span class="field-label">简介</span>
              <input
                ref="summaryInput"
                v-model="formSummary"
                type="text"
                maxlength="200"
                placeholder="这次番茄完成了什么？"
              />
            </label>

            <label class="field">
              <span class="field-label">Feat 列表 <em>每行一条</em></span>
              <textarea v-model="formFeats" rows="4" maxlength="4000" placeholder="接入鉴权接口&#10;补充错误提示"></textarea>
            </label>

            <div class="field">
              <div class="md-label-row">
                <span class="field-label">详细记录（Markdown）</span>
                <div class="md-tabs" role="group" aria-label="Markdown 编写与预览">
                  <button type="button" :class="{ active: tab === 'edit' }" @click="tab = 'edit'">编写</button>
                  <button type="button" :class="{ active: tab === 'preview' }" @click="tab = 'preview'">预览</button>
                </div>
              </div>

              <div v-if="tab === 'edit'" class="md-edit-wrap">
                <div class="md-toolbar">
                  <button type="button" @click="insertSnippet(FORMULA_SNIPPET)">插入公式</button>
                  <button type="button" @click="insertSnippet(FLOW_SNIPPET)">流程图</button>
                  <button type="button" @click="insertSnippet(MINDMAP_SNIPPET)">思维导图</button>
                  <button type="button" @click="chooseImage">插入图片</button>
                </div>
                <textarea
                  ref="detailEditor"
                  v-model="formDetail"
                  class="md-editor"
                  rows="10"
                  maxlength="20000"
                  placeholder="# 本次专注记录&#10;&#10;- 做了什么&#10;- 遇到什么问题&#10;- 下一步计划"
                  @paste="onPasteImage"
                  @drop="onDropImage"
                  @dragover="onDragOver"
                ></textarea>
                <p class="md-tip">
                  支持 $公式$、mermaid 流程图、markmap 思维导图；图片可直接粘贴或拖入，单张不超过 10MB。
                </p>
                <p v-if="assetError" class="md-tip error">{{ assetError }}</p>
              </div>
              <div v-else class="md-preview">
                <MarkdownView v-if="formDetail.trim()" :content="formDetail" />
                <p v-else class="md-empty">暂无内容</p>
              </div>
            </div>
          </template>
        </div>

        <!-- 底部操作 -->
        <footer class="detail-foot">
          <template v-if="!editing">
            <button type="button" class="btn-danger" @click="removeRecord">删除记录</button>
            <div class="foot-right">
              <button type="button" class="btn-ghost" @click="close">关闭</button>
              <button type="button" class="btn-primary" @click="startEdit">编辑详情</button>
            </div>
          </template>
          <template v-else>
            <span class="edit-hint">支持标题、列表、代码块、表格等 Markdown 语法</span>
            <div class="foot-right">
              <button type="button" class="btn-ghost" :disabled="saving" @click="cancelEdit">取消</button>
              <button type="button" class="btn-primary" :disabled="saving" @click="submit">
                {{ saving ? '保存中…' : '保存修改' }}
              </button>
            </div>
          </template>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.detail-mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: stretch;
  justify-content: flex-end;
  background: rgba(32, 20, 16, 0.42);
  backdrop-filter: blur(4px);
}

/* 右侧抽屉：占满窗口高度，给 Markdown 留出完整阅读区域 */
.detail-card {
  width: min(820px, 92vw);
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--panel-bg);
  color: var(--ink);
  border-radius: 22px 0 0 22px;
  box-shadow: -24px 0 80px rgba(0, 0, 0, 0.32);
  overflow: hidden;
}

.detail-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 22px;
  border-bottom: 1px solid var(--line);
}

.back-btn {
  flex: 0 0 auto;
  padding: 5px 9px;
  border-radius: 8px;
  color: var(--ink-soft);
  font-size: 12px;
  transition: background 0.15s ease, color 0.15s ease;
}

.back-btn:hover {
  background: #f2ece5;
  color: var(--ink);
}

.head-meta {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  white-space: nowrap;
}

.detail-date {
  font-weight: 600;
  color: var(--ink);
}

.meta-sep {
  opacity: 0.5;
}

.duration-chip {
  margin-left: 4px;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 10.5px;
  font-weight: 600;
}

.close-btn {
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  color: var(--ink-soft);
  font-size: 13px;
  transition: background 0.15s ease, color 0.15s ease;
}

.close-btn:hover {
  background: #f2ece5;
  color: var(--ink);
}

.detail-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 24px 38px 30px;
}

.eyebrow {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: var(--accent);
}

.detail-title {
  margin-top: 6px;
  font-size: 26px;
  font-weight: 600;
  line-height: 1.35;
  letter-spacing: 0.01em;
  word-break: break-word;
}

.detail-section {
  margin-top: 20px;
}

.section-title {
  margin-bottom: 9px;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--ink-soft);
}

.detail-feats {
  display: flex;
  flex-direction: column;
  gap: 5px;
  list-style: none;
  padding: 0;
}

.detail-feats li {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--ink);
}

.feat-dot {
  flex: 0 0 5px;
  width: 5px;
  height: 5px;
  margin-top: 7px;
  border-radius: 50%;
  background: var(--accent);
}

.md-empty {
  padding: 18px;
  border: 1px dashed var(--line);
  border-radius: 10px;
  font-size: 12px;
  color: var(--ink-soft);
  text-align: center;
}

/* 右侧抽屉空间更宽，Markdown 正文同步放大，长文阅读更舒服 */
.detail-body :deep(.markdown-body) {
  font-size: 14.5px;
  line-height: 1.85;
}

.detail-body :deep(.markdown-body h1) {
  font-size: 24px;
}

.detail-body :deep(.markdown-body h2) {
  font-size: 19px;
}

/* ------------------------------ 编辑表单 ------------------------------ */
.field {
  display: block;
  margin-top: 16px;
}

.field-label {
  display: block;
  margin-bottom: 6px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-soft);
  letter-spacing: 0.04em;
}

.field-label em {
  font-style: normal;
  font-weight: 400;
  opacity: 0.72;
}

.field input,
.field textarea {
  width: 100%;
  padding: 10px 13px;
  border: 1px solid transparent;
  border-radius: 11px;
  background: var(--field-bg);
  color: var(--ink);
  font-size: 13.5px;
  line-height: 1.55;
  outline: none;
  transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.field textarea {
  resize: vertical;
  min-height: 84px;
  max-height: 180px;
}

.field input::placeholder,
.field textarea::placeholder {
  color: #b3a69c;
}

.field input:focus,
.field textarea:focus {
  background: #fff;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.md-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
}

.md-label-row .field-label {
  margin-bottom: 0;
}

.md-tabs {
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  background: #f1ebe4;
}

.md-tabs button {
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 11px;
  color: var(--ink-soft);
  transition: background 0.15s ease, color 0.15s ease;
}

.md-tabs button.active {
  background: #fff;
  color: var(--accent-ink);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(70, 40, 30, 0.12);
}

.md-editor {
  min-height: 320px !important;
  max-height: 480px !important;
  font-family: "Cascadia Code", Consolas, "Courier New", monospace !important;
  font-size: 13px !important;
  line-height: 1.75 !important;
}

.md-edit-wrap {
  display: flex;
  flex-direction: column;
}

.md-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 6px;
}

.md-toolbar button {
  padding: 4px 10px;
  border-radius: 7px;
  background: #f1ebe4;
  color: var(--ink-soft);
  font-size: 11px;
  transition: background 0.15s ease, color 0.15s ease;
}

.md-toolbar button:hover {
  background: #e8dfd5;
  color: var(--ink);
}

.md-tip {
  margin-top: 6px;
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--ink-soft);
}

.md-tip.error {
  color: #c0392b;
}

.md-preview {
  min-height: 320px;
  max-height: 480px;
  overflow-y: auto;
  padding: 18px 20px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: #fff;
}

/* ------------------------------ AI 复盘 ------------------------------ */
.ai-review {
  padding: 14px 16px;
  border: 1px solid #f0e2d8;
  border-radius: 12px;
  background: #fdf7f2;
}

.ai-review-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}

.ai-review-head .section-title {
  margin-bottom: 0;
}

.ai-refresh {
  padding: 3px 9px;
  border-radius: 6px;
  color: var(--accent-ink);
  font-size: 10.5px;
  font-weight: 600;
  transition: background 0.15s ease;
}

.ai-refresh:hover:not(:disabled) {
  background: var(--accent-soft);
}

.ai-refresh:disabled {
  opacity: 0.6;
  cursor: default;
}

.ai-review-loading {
  font-size: 11.5px;
  color: var(--ink-soft);
}

.ai-review-error {
  padding: 7px 10px;
  border-radius: 8px;
  background: #fdecea;
  color: #b23a30;
  font-size: 11.5px;
  line-height: 1.6;
}

.ai-review-muted {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  font-size: 11.5px;
  line-height: 1.65;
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

.ai-knowledge {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-bottom: 9px;
}

.ai-knowledge-chip {
  padding: 3px 9px;
  border-radius: 999px;
  background: #fff;
  border: 1px solid #f0ddd1;
  color: var(--accent-ink);
  font-size: 10.5px;
  line-height: 1.5;
}

.ai-alignment-line {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--ink);
}

.ai-alignment {
  flex: 0 0 auto;
  margin-top: 1px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
}

.ai-alignment.good {
  background: var(--accent-soft);
  color: var(--accent-ink);
}

.ai-alignment.partial {
  background: #fbf0d9;
  color: #9a6b1f;
}

.ai-alignment.bad {
  background: #fdecea;
  color: #b23a30;
}

.ai-alignment.none {
  background: #f1ece7;
  color: #9d9084;
}

.ai-alignment-reason {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--ink-soft);
}

.ai-comment {
  margin-top: 7px;
  padding-top: 7px;
  border-top: 1px dashed #f0e2d8;
  font-size: 12px;
  line-height: 1.7;
  color: var(--ink);
}

/* ------------------------------ 底部操作 ------------------------------ */
.detail-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 13px 22px;
  border-top: 1px solid var(--line);
  background: #fffdf9;
}

.foot-right {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.edit-hint {
  font-size: 10.5px;
  color: var(--ink-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.btn-ghost,
.btn-primary,
.btn-danger {
  padding: 9px 16px;
  border-radius: 10px;
  font-size: 12.5px;
  transition: background 0.15s ease, color 0.15s ease, filter 0.15s ease,
    transform 0.12s ease;
}

.btn-ghost {
  color: var(--ink-soft);
}

.btn-ghost:hover:not(:disabled) {
  background: #f2ebe4;
  color: var(--ink);
}

.btn-primary {
  background: var(--accent);
  color: #fff;
  font-weight: 600;
}

.btn-primary:hover:not(:disabled) {
  filter: brightness(1.06);
}

.btn-primary:active:not(:disabled) {
  transform: scale(0.98);
}

.btn-danger {
  color: #c0392b;
}

.btn-danger:hover {
  background: #fbe3e0;
}

.btn-primary:disabled,
.btn-ghost:disabled,
.btn-danger:disabled {
  opacity: 0.55;
  cursor: default;
}

/* 弹窗过渡 */
.detail-enter-active,
.detail-leave-active {
  transition: opacity 0.2s ease;
}

.detail-enter-active .detail-card,
.detail-leave-active .detail-card {
  transition: transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.detail-enter-from,
.detail-leave-to {
  opacity: 0;
}

.detail-enter-from .detail-card,
.detail-leave-to .detail-card {
  /* 抽屉从右侧滑入 / 滑出 */
  transform: translateX(32px);
}
</style>
