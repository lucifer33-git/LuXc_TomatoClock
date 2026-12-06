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

const props = defineProps({
  visible: { type: Boolean, default: false },
  record: { type: Object, default: null },
  saving: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'save', 'remove'])

const editing = ref(false)
const tab = ref('edit') // edit | preview
const formSummary = ref('')
const formFeats = ref('')
const formDetail = ref('')
const summaryInput = ref(null)

const dateLabel = computed(() => (props.record ? formatFullDateCn(props.record.date) : ''))
const timeRange = computed(() =>
  props.record ? formatTimeRange(props.record.startedAt, props.record.endedAt) : ''
)
const duration = computed(() => props.record?.durationMinutes || 25)
const summary = computed(() => props.record?.summary || '未填写简介')
const feats = computed(() => props.record?.feats || [])

/** 打开详情或保存成功后，重置表单并回到阅读模式 */
watch(
  () => [props.visible, props.record],
  ([visible]) => {
    if (!visible || !props.record) return
    formSummary.value = props.record.summary || ''
    formFeats.value = (props.record.feats || []).join('\n')
    formDetail.value = props.record.detailMarkdown || ''
    editing.value = false
    tab.value = 'edit'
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
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))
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

              <textarea
                v-if="tab === 'edit'"
                v-model="formDetail"
                class="md-editor"
                rows="10"
                maxlength="20000"
                placeholder="# 本次专注记录&#10;&#10;- 做了什么&#10;- 遇到什么问题&#10;- 下一步计划"
              ></textarea>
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

.md-preview {
  min-height: 320px;
  max-height: 480px;
  overflow-y: auto;
  padding: 18px 20px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: #fff;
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
