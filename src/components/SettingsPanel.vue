<script setup>
/**
 * 设置页
 * - 手动填写 API Key / Base URL / 模型名，保存到用户数据目录的 ai-config.json；
 * - key 使用密码框，保存后不回显完整内容，只展示尾号；
 * - 环境变量优先于本地文件，页面明确提示当前实际来源；
 * - 保存前可以测试连接，错误信息统一脱敏，不会夹带 key。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { aiConfigLabel, aiSourceLabel, getAiStatus, unwrapAi } from '../utils/ai.js'

const props = defineProps({
  active: { type: Boolean, default: false }
})

const config = ref(null)
const loading = ref(false)
const saving = ref(false)
const testing = ref(false)
const error = ref('')
const message = ref('')
const testResult = ref('')

const form = ref({ apiKey: '', baseUrl: '', model: '' })

const configured = computed(() => Boolean(config.value?.configured))
const sourceLabel = computed(() => aiSourceLabel(config.value))
const envKeyPresent = computed(() => Boolean(config.value?.env?.keyPresent))
const fileKeyTail = computed(() => config.value?.file?.keyTail || '')
const configLabel = computed(() => aiConfigLabel(config.value))

const keyPlaceholder = computed(() => {
  if (fileKeyTail.value) return `已保存（尾号 ${fileKeyTail.value}），留空表示不修改`
  if (envKeyPresent.value) return '环境变量已提供 key，可留空'
  return '请输入 API Key'
})

const hasAnyKey = computed(
  () => Boolean(form.value.apiKey.trim()) || Boolean(config.value?.file?.hasKey) || envKeyPresent.value
)

/** 把主进程返回的配置摘要写入界面；表单只回填文件里的值，不回填 key */
function applyConfig(data) {
  config.value = data
  form.value = {
    apiKey: '',
    baseUrl: data?.file?.baseUrl || '',
    model: data?.file?.model || ''
  }
}

async function loadConfig() {
  if (!window.tomato?.ai) {
    error.value = '当前环境不支持 AI 配置'
    return
  }
  loading.value = true
  error.value = ''
  try {
    applyConfig(unwrapAi(await window.tomato.ai.getConfig()))
  } catch (err) {
    error.value = err?.message || '读取 AI 配置失败'
  } finally {
    loading.value = false
  }
}

async function saveConfig() {
  if (saving.value) return
  error.value = ''
  message.value = ''
  testResult.value = ''

  const model = form.value.model.trim()
  if (!model) {
    error.value = '请填写模型名，例如 gpt-4o-mini'
    return
  }
  if (!hasAnyKey.value) {
    error.value = '请填写 API Key'
    return
  }

  saving.value = true
  try {
    const data = unwrapAi(
      await window.tomato.ai.saveConfig({
        apiKey: form.value.apiKey.trim(),
        baseUrl: form.value.baseUrl.trim(),
        model
      })
    )
    applyConfig(data)
    message.value = envKeyPresent.value
      ? '已保存到本地配置文件；检测到环境变量，实际仍以环境变量为准。'
      : '已保存到本地配置文件。'
  } catch (err) {
    error.value = err?.message || '保存配置失败'
  } finally {
    saving.value = false
  }
}

async function testConnection() {
  if (testing.value) return
  error.value = ''
  message.value = ''
  testResult.value = ''

  if (!hasAnyKey.value) {
    error.value = '请先填写 API Key 或保存配置'
    return
  }

  testing.value = true
  try {
    const data = unwrapAi(
      await window.tomato.ai.testConnection({
        apiKey: form.value.apiKey.trim(),
        baseUrl: form.value.baseUrl.trim(),
        model: form.value.model.trim()
      })
    )
    testResult.value = `连接成功 · ${data.latencyMs}ms · ${data.model}`
  } catch (err) {
    error.value = err?.message || '连接测试失败'
  } finally {
    testing.value = false
  }
}

async function clearConfig() {
  if (!window.confirm('确定清除本地保存的 AI 配置吗？环境变量配置不受影响。')) return
  error.value = ''
  message.value = ''
  testResult.value = ''
  try {
    const data = unwrapAi(await window.tomato.ai.clearConfig())
    applyConfig(data)
    message.value = envKeyPresent.value
      ? '已清除本地配置；当前仍会使用环境变量。'
      : '已清除本地配置。'
  } catch (err) {
    error.value = err?.message || '清除配置失败'
  }
}

watch(
  () => props.active,
  (active) => {
    if (active) loadConfig()
  }
)

onMounted(() => {
  if (props.active) loadConfig()
})
</script>

<template>
  <section class="settings-panel">
    <header class="panel-head">
      <div>
        <p class="eyebrow">设置</p>
        <h2 class="panel-title">AI 接入</h2>
        <p class="panel-sub">用于计划解析、番茄复盘与复习出题；不配置也不影响计时和日志。</p>
      </div>
      <span class="status-chip" :class="{ on: configured }">
        {{ configured ? `已配置 · ${sourceLabel}` : '未配置' }}
      </span>
    </header>

    <div class="settings-body">
      <p v-if="loading" class="line-muted">读取配置中…</p>
      <p v-if="error" class="form-error">{{ error }}</p>
      <p v-if="message" class="form-message">{{ message }}</p>
      <p v-if="testResult" class="test-success">{{ testResult }}</p>

      <!-- 环境变量提示 -->
      <section v-if="envKeyPresent" class="env-notice">
        <span class="env-badge">环境变量优先</span>
        <div class="env-text">
          <p>检测到 OPENAI_API_KEY，当前实际使用环境变量配置，本页保存的文件配置只作为兜底。</p>
          <p v-if="config?.env?.model || config?.env?.baseUrl" class="env-detail">
            <span v-if="config?.env?.model">模型：{{ config.env.model }}</span>
            <span v-if="config?.env?.baseUrl">Base URL：{{ config.env.baseUrl }}</span>
          </p>
        </div>
      </section>

      <!-- 配置表单 -->
      <section class="form-card">
        <label class="field">
          <span class="field-label">API Key</span>
          <input
            v-model="form.apiKey"
            type="password"
            autocomplete="new-password"
            spellcheck="false"
            :placeholder="keyPlaceholder"
          />
          <span class="field-tip">
            密码形式输入；保存后只显示尾号，不会回显完整 key。
            <template v-if="fileKeyTail">当前文件中的 key 尾号：{{ fileKeyTail }}</template>
          </span>
        </label>

        <label class="field">
          <span class="field-label">Base URL <em>可选</em></span>
          <input
            v-model="form.baseUrl"
            type="text"
            spellcheck="false"
            :placeholder="config?.env?.baseUrl || 'https://api.openai.com/v1'"
          />
          <span class="field-tip">兼容 OpenAI 的服务地址，留空使用默认地址。</span>
        </label>

        <label class="field">
          <span class="field-label">模型名</span>
          <input
            v-model="form.model"
            type="text"
            spellcheck="false"
            :placeholder="config?.env?.model || '例如 gpt-4o-mini'"
          />
        </label>

        <div class="form-actions">
          <button type="button" class="btn-primary" :disabled="saving" @click="saveConfig">
            {{ saving ? '保存中…' : '保存配置' }}
          </button>
          <button type="button" class="btn-ghost" :disabled="testing" @click="testConnection">
            {{ testing ? '测试中…' : '测试连接' }}
          </button>
          <button
            v-if="config?.file?.hasKey || config?.file?.model || config?.file?.baseUrl"
            type="button"
            class="btn-ghost danger"
            @click="clearConfig"
          >
            清除本地配置
          </button>
        </div>
      </section>

      <!-- 存储说明 -->
      <section class="note-card">
        <h3 class="note-title">存储与安全</h3>
        <ul class="note-list">
          <li>配置保存在本机用户数据目录，不随安装包分发，也不会写入源码或日志。</li>
          <li>该文件已加入 .gitignore；请不要把 key 提交到仓库或粘贴到聊天中。</li>
          <li>环境变量优先：同时存在 OPENAI_API_KEY 时，以环境变量为准。</li>
        </ul>
        <p v-if="configLabel" class="config-path">配置文件：{{ configLabel }}</p>
        <p v-if="!configured" class="line-muted">
          未配置时，计划解析、复盘、出题等入口会显示「未配置，去设置」，其余功能不受影响。
        </p>
      </section>
    </div>
  </section>
</template>

<style scoped>
.settings-panel {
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

.panel-sub {
  margin-top: 4px;
  font-size: 11px;
  line-height: 1.55;
  color: var(--ink-soft);
}

.status-chip {
  flex: 0 0 auto;
  margin-top: 3px;
  padding: 4px 10px;
  border-radius: 999px;
  background: #f1ece7;
  color: #9d9084;
  font-size: 10.5px;
  font-weight: 600;
}

.status-chip.on {
  background: var(--accent-soft);
  color: var(--accent-ink);
}

.settings-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 24px 22px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.line-muted {
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.form-error {
  padding: 7px 10px;
  border-radius: 8px;
  background: #fdecea;
  color: #b23a30;
  font-size: 11.5px;
  line-height: 1.55;
}

.form-message {
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 11.5px;
  line-height: 1.55;
}

.test-success {
  padding: 7px 10px;
  border-radius: 8px;
  background: #eaf5ec;
  color: #2f7a45;
  font-size: 11.5px;
  line-height: 1.55;
}

.env-notice {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 13px;
  border: 1px solid #f0e2d8;
  border-radius: 12px;
  background: #fdf7f2;
}

.env-badge {
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--accent);
  color: #fff;
  font-size: 9.5px;
  font-weight: 700;
}

.env-text p {
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.env-detail {
  margin-top: 2px;
  display: flex;
  gap: 10px;
  color: #a89b90;
}

.form-card {
  padding: 14px 16px 15px;
  border: 1px solid #f1e9e1;
  border-radius: 14px;
  background: #fffdfb;
}

.field {
  display: block;
  margin-top: 12px;
}

.field:first-child {
  margin-top: 0;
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

.field input {
  width: 100%;
  padding: 9px 12px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: var(--field-bg);
  color: var(--ink);
  font-size: 12.5px;
  line-height: 1.5;
  outline: none;
  transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.field input::placeholder {
  color: #b3a69c;
}

.field input:focus {
  background: #fff;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.field-tip {
  display: block;
  margin-top: 5px;
  font-size: 10px;
  line-height: 1.55;
  color: var(--ink-soft);
  word-break: break-all;
}

.form-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 15px;
}

.btn-primary,
.btn-ghost {
  padding: 8px 15px;
  border-radius: 9px;
  font-size: 12px;
  transition: background 0.15s ease, color 0.15s ease, filter 0.15s ease;
}

.btn-primary {
  background: var(--accent);
  color: #fff;
  font-weight: 600;
}

.btn-primary:hover:not(:disabled) {
  filter: brightness(1.06);
}

.btn-ghost {
  color: var(--ink-soft);
}

.btn-ghost:hover:not(:disabled) {
  background: #f2ebe4;
  color: var(--ink);
}

.btn-ghost.danger {
  margin-left: auto;
  color: #b23a30;
}

.btn-ghost.danger:hover {
  background: #fdecea;
}

.btn-primary:disabled,
.btn-ghost:disabled {
  opacity: 0.55;
  cursor: default;
}

.note-card {
  padding: 13px 16px;
  border: 1px solid #f1e9e1;
  border-radius: 14px;
  background: #faf6f0;
}

.note-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink);
}

.note-list {
  margin-top: 6px;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 10.5px;
  line-height: 1.65;
  color: var(--ink-soft);
}

.note-list li::marker {
  color: var(--accent);
}

.config-path {
  margin-top: 7px;
  font-size: 10px;
  color: #a89b90;
  word-break: break-all;
}
</style>
