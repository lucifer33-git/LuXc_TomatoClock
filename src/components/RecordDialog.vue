<script setup>
/**
 * 番茄完成弹窗
 * 一次专注结束后弹出，收集：
 * - 简介（类似 commit message，卡片标题）
 * - feat 列表（本次番茄内完成的事项，每行一条）
 * - Markdown 详细记录（可选，稍后可在详情页继续编辑）
 *
 * 支持 Enter 保存、Esc 关闭；中文输入法组合输入时不会误触发保存。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { formatTimeRange } from '../utils/date.js'
import { handleImageDrop, handleImagePaste } from '../utils/assets.js'

const props = defineProps({
  visible: { type: Boolean, default: false },
  // 本次专注的元信息：{ durationMinutes, startedAt, endedAt }
  session: { type: Object, default: null },
  saving: { type: Boolean, default: false }
})

const emit = defineEmits(['save', 'cancel'])

const summary = ref('')
const featsText = ref('')
const detailMarkdown = ref('')
const summaryInput = ref(null)
const detailInput = ref(null)
const assetError = ref('')
let assetErrorTimer = null

function setAssetError(message) {
  assetError.value = message
  if (assetErrorTimer) clearTimeout(assetErrorTimer)
  assetErrorTimer = setTimeout(() => {
    assetError.value = ''
  }, 4000)
}

async function onPasteImage(event) {
  await handleImagePaste(event, detailInput.value, setAssetError)
}

async function onDropImage(event) {
  await handleImageDrop(event, detailInput.value, setAssetError)
}

function onDragOver(event) {
  if (Array.from(event.dataTransfer?.types || []).includes('Files')) event.preventDefault()
}

const metaText = computed(() => {
  if (!props.session) return ''
  return `${props.session.durationMinutes} 分钟 · ${formatTimeRange(
    props.session.startedAt,
    props.session.endedAt
  )}`
})

/** 每次打开都清空表单并聚焦简介，保证记录只属于本次番茄 */
watch(
  () => props.visible,
  async (visible) => {
    if (!visible) return
    summary.value = ''
    featsText.value = ''
    detailMarkdown.value = ''
    assetError.value = ''
    await nextTick()
    summaryInput.value?.focus()
  }
)

function submit() {
  if (props.saving) return
  const feats = featsText.value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean)

  emit('save', {
    summary: summary.value.trim(),
    feats,
    detailMarkdown: detailMarkdown.value
  })
}

function cancel() {
  if (props.saving) return
  emit('cancel')
}

/** 简介输入框内按 Enter 直接保存；输入法组合状态保持原样 */
function handleEnter(event) {
  if (event.isComposing) return
  event.preventDefault()
  submit()
}

/** Esc 关闭弹窗 */
function handleKeydown(event) {
  if (!props.visible) return
  if (event.key === 'Escape') {
    event.preventDefault()
    cancel()
  }
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
  if (assetErrorTimer) clearTimeout(assetErrorTimer)
})
</script>

<template>
  <Transition name="dialog">
    <div v-if="visible" class="dialog-mask" @mousedown.self="cancel">
      <form class="dialog-card" @submit.prevent="submit">
        <header class="dialog-head">
          <p class="dialog-eyebrow">POMODORO DONE</p>
          <h2 class="dialog-title">完成一个番茄钟</h2>
          <p class="dialog-sub">记下这次专注的成果，详细内容稍后可在详情页继续补充。</p>
        </header>

        <p v-if="metaText" class="meta">
          <span class="meta-dot" aria-hidden="true"></span>
          {{ metaText }}
        </p>

        <label class="field">
          <span class="field-label">简介</span>
          <input
            ref="summaryInput"
            v-model="summary"
            type="text"
            maxlength="200"
            placeholder="这次番茄完成了什么？例如：完成登录页联调"
            @keydown.enter="handleEnter"
          />
        </label>

        <label class="field">
          <span class="field-label">Feat 列表 <em>每行一条</em></span>
          <textarea
            v-model="featsText"
            rows="3"
            maxlength="4000"
            placeholder="接入鉴权接口&#10;补充错误提示&#10;修复回调竞态"
            @keydown.ctrl.enter.prevent="submit"
          ></textarea>
        </label>

        <label class="field">
          <span class="field-label">详细记录 <em>支持 Markdown，可选</em></span>
          <textarea
            ref="detailInput"
            v-model="detailMarkdown"
            class="markdown-field"
            rows="4"
            maxlength="20000"
            placeholder="# 本次专注记录&#10;&#10;- 做了什么&#10;- 遇到什么问题&#10;- 下一步计划"
            @keydown.ctrl.enter.prevent="submit"
            @paste="onPasteImage"
            @drop="onDropImage"
            @dragover="onDragOver"
          ></textarea>
          <span class="field-tip">支持公式与图表语法；图片可粘贴或拖入，单张不超过 10MB。</span>
          <span v-if="assetError" class="field-tip error">{{ assetError }}</span>
        </label>

        <footer class="dialog-actions">
          <button type="button" class="btn-ghost" :disabled="saving" @click="cancel">不记录</button>
          <button type="submit" class="btn-primary" :disabled="saving">
            {{ saving ? '保存中…' : '保存记录' }}
          </button>
        </footer>
      </form>
    </div>
  </Transition>
</template>

<style scoped>
.dialog-mask {
  position: fixed;
  inset: 0;
  z-index: 55;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 22px;
  background: rgba(38, 22, 18, 0.38);
  backdrop-filter: blur(3px);
}

.dialog-card {
  width: 480px;
  max-width: 100%;
  max-height: 90vh;
  overflow-y: auto;
  background: var(--panel-bg);
  color: var(--ink);
  border-radius: 20px;
  padding: 24px 26px 20px;
  box-shadow: 0 32px 90px rgba(0, 0, 0, 0.34);
}

.dialog-eyebrow {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: var(--accent);
}

.dialog-title {
  margin-top: 6px;
  font-size: 20px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.dialog-sub {
  margin-top: 5px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--ink-soft);
}

.meta {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin-top: 12px;
  padding: 5px 11px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 11.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.meta-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
}

.field {
  display: block;
  margin-top: 14px;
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

.field-tip {
  display: block;
  margin-top: 6px;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--ink-soft);
}

.field-tip.error {
  color: #c0392b;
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
  min-height: 74px;
  resize: vertical;
  max-height: 180px;
}

.field textarea.markdown-field {
  min-height: 96px;
  font-family: "Cascadia Code", Consolas, "Courier New", monospace;
  font-size: 12px;
  line-height: 1.65;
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

.dialog-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 18px;
}

.btn-ghost {
  padding: 10px 16px;
  border-radius: 10px;
  color: var(--ink-soft);
  font-size: 13px;
  transition: background 0.15s ease, color 0.15s ease;
}

.btn-ghost:hover:not(:disabled) {
  background: #f2ebe4;
  color: var(--ink);
}

.btn-primary {
  padding: 10px 20px;
  border-radius: 10px;
  background: var(--accent);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.02em;
  transition: filter 0.15s ease, transform 0.12s ease;
}

.btn-primary:hover:not(:disabled) {
  filter: brightness(1.06);
}

.btn-primary:active:not(:disabled) {
  transform: scale(0.98);
}

.btn-primary:disabled,
.btn-ghost:disabled {
  opacity: 0.6;
  cursor: default;
}

/* 弹窗过渡 */
.dialog-enter-active,
.dialog-leave-active {
  transition: opacity 0.18s ease;
}

.dialog-enter-active .dialog-card,
.dialog-leave-active .dialog-card {
  transition: transform 0.18s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.dialog-enter-from,
.dialog-leave-to {
  opacity: 0;
}

.dialog-enter-from .dialog-card,
.dialog-leave-to .dialog-card {
  transform: translateY(8px) scale(0.98);
}
</style>
