<script setup>
/**
 * 番茄完成 / 编辑记录弹窗
 * - create 模式：专注结束时弹出，记录「完成了什么」与可选备注
 * - edit 模式：修改已有记录的事项与备注
 * 支持 Enter 保存、Esc 关闭；中文输入法组合输入时不会误触发保存。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { formatTime } from '../utils/date.js'

const props = defineProps({
  visible: { type: Boolean, default: false },
  mode: { type: String, default: 'create' }, // create | edit
  record: { type: Object, default: null },
  saving: { type: Boolean, default: false }
})

const emit = defineEmits(['save', 'cancel'])

const task = ref('')
const note = ref('')
const taskInput = ref(null)

const isEdit = computed(() => props.mode === 'edit')

const title = computed(() => (isEdit.value ? '编辑这条记录' : '完成一个番茄钟'))
const subtitle = computed(() =>
  isEdit.value ? '修改事项或补充备注。' : '花 10 秒钟，记下这段时间做了什么。'
)

const metaText = computed(() => {
  if (!props.record) return ''
  return `${props.record.focusMinutes} 分钟 · ${formatTime(props.record.completedAt)} 完成`
})

/** 弹窗打开时同步表单内容并聚焦输入框 */
watch(
  () => props.visible,
  async (visible) => {
    if (!visible) return
    task.value = props.record?.task || ''
    note.value = props.record?.note || ''
    await nextTick()
    taskInput.value?.focus()
  }
)

function submit() {
  if (props.saving) return
  emit('save', { task: task.value.trim(), note: note.value.trim() })
}

function cancel() {
  if (props.saving) return
  emit('cancel')
}

/** Enter 保存；输入法组合状态（如中文拼音）下保持原样 */
function handleEnter(event) {
  if (event.isComposing) return
  event.preventDefault()
  submit()
}

/** Esc 关闭弹窗，跟随弹窗可见性注册，避免全局副作用 */
function handleKeydown(event) {
  if (!props.visible) return
  if (event.key === 'Escape') {
    event.preventDefault()
    cancel()
  }
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))
</script>

<template>
  <Transition name="dialog">
    <div v-if="visible" class="dialog-mask" @mousedown.self="cancel">
      <form class="dialog-card" @submit.prevent="submit">
        <header class="dialog-head">
          <p class="dialog-eyebrow">{{ isEdit ? 'EDIT RECORD' : 'POMODORO DONE' }}</p>
          <h2 class="dialog-title">{{ title }}</h2>
          <p class="dialog-sub">{{ subtitle }}</p>
        </header>

        <p v-if="metaText" class="meta">
          <span class="meta-dot" aria-hidden="true"></span>
          {{ metaText }}
        </p>

        <label class="field">
          <span class="field-label">完成事项</span>
          <input
            ref="taskInput"
            v-model="task"
            type="text"
            maxlength="200"
            placeholder="例如：完成登录页联调"
            @keydown.enter="handleEnter"
          />
        </label>

        <label class="field">
          <span class="field-label">备注 <em>可选</em></span>
          <textarea
            v-model="note"
            rows="3"
            maxlength="1000"
            placeholder="补充说明、心得，或需要跟进的事…"
            @keydown.ctrl.enter.prevent="submit"
          ></textarea>
        </label>

        <footer class="dialog-actions">
          <button type="button" class="btn-ghost" :disabled="saving" @click="cancel">
            {{ isEdit ? '取消' : '不记录' }}
          </button>
          <button type="submit" class="btn-primary" :disabled="saving">
            {{ saving ? '保存中…' : isEdit ? '保存修改' : '保存记录' }}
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
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(38, 22, 18, 0.38);
  backdrop-filter: blur(3px);
}

.dialog-card {
  width: 424px;
  max-width: 100%;
  background: var(--panel-bg);
  color: var(--ink);
  border-radius: 20px;
  padding: 26px 26px 22px;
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
  margin-top: 14px;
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
  opacity: 0.7;
}

.field input,
.field textarea {
  width: 100%;
  padding: 11px 13px;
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
  min-height: 86px;
  resize: vertical;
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

.dialog-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 22px;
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
