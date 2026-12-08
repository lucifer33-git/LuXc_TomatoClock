<script setup>
/**
 * 复习页
 * - 每日复习：知识点池来自所有番茄 feat 与未掌握错题的知识点，随机抽 5 道题；
 * - AI 可用时由主进程生成填空 / 判断，失败或未配置时自动降级为规则模板；
 * - 答错可以一键加入错题本；
 * - 错题本支持手动录入、行内编辑、删除与标记已掌握，并纳入后续复习题库。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { aiSourceLabel, getAiStatus, unwrapAi } from '../utils/ai.js'

const props = defineProps({
  active: { type: Boolean, default: false }
})

const emit = defineEmits(['open-settings'])

const TYPE_LABELS = { fill: '填空', judge: '判断', short: '简答' }

const tab = ref('review') // review 每日复习 | mistakes 错题本

const loading = ref(false)
const loadError = ref('')

const aiStatus = ref(null)
const feats = ref([])
const mistakes = ref([])

const statusLabel = computed(() => aiSourceLabel(aiStatus.value))
const pendingMistakeCount = computed(() => mistakes.value.filter((item) => !item.mastered).length)

/** 知识点池：番茄 feat 去重 + 未掌握错题的知识点；顺序稳定，方便计数 */
const knowledgePool = computed(() => {
  const seen = new Set()
  const list = []

  for (const feat of feats.value) {
    const text = String(feat.text || '').trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    list.push({ text, source: '番茄 feat' })
  }

  for (const item of mistakes.value) {
    if (item.mastered) continue
    const text = String(item.knowledge || '').trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    list.push({ text, source: '错题本' })
  }

  return list
})

const poolCount = computed(() => knowledgePool.value.length)

function typeLabel(type) {
  return TYPE_LABELS[type] || '简答'
}

function goSettings() {
  emit('open-settings')
}

/* ------------------------------ 数据加载 ------------------------------ */
async function loadData() {
  if (!props.active || loading.value) return
  loading.value = true
  loadError.value = ''
  try {
    aiStatus.value = await getAiStatus()

    if (window.tomato?.records?.listFeats) {
      const list = await window.tomato.records.listFeats()
      feats.value = Array.isArray(list) ? list : []
    } else {
      feats.value = []
    }

    await refreshMistakes()
  } catch (error) {
    loadError.value = error?.message || '读取复习数据失败'
  } finally {
    loading.value = false
  }
}

async function refreshMistakes() {
  if (!window.tomato?.ai) {
    mistakes.value = []
    return
  }
  const list = unwrapAi(await window.tomato.ai.listMistakes())
  mistakes.value = Array.isArray(list) ? list : []
}

/* ------------------------------ 出题逻辑 ------------------------------ */
const quiz = ref([])
const quizLoading = ref(false)
const quizError = ref('')
const quizNotice = ref('')
let quizTicket = 0

const answeredCount = computed(() => quiz.value.filter((item) => item.submitted).length)
const correctCount = computed(() => quiz.value.filter((item) => item.isCorrect).length)

/** 给题目补齐答题状态，避免模板里到处判空 */
function normalizeQuestion(raw, index, source) {
  const type = raw?.type === 'judge' ? 'judge' : 'fill'
  return {
    key: `q-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    type,
    question: String(raw?.question || '').trim(),
    answer: String(raw?.answer || '').trim(),
    explanation: String(raw?.explanation || '').trim(),
    knowledge: String(raw?.knowledge || '').trim(),
    source,
    userAnswer: '',
    submitted: false,
    isCorrect: null,
    hint: '',
    saved: false,
    savedId: ''
  }
}

/** Fisher–Yates 洗牌，保证每次「换一批」顺序不同 */
function shuffle(list) {
  const copy = list.slice()
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const temp = copy[i]
    copy[i] = copy[j]
    copy[j] = temp
  }
  return copy
}

/** 规则模板：够长的知识点挖空为填空，过短的知识点转为判断题 */
function pointQuestion(point) {
  const text = String(point || '').trim()
  if (text.length >= 6) {
    const blankLength = text.length >= 14 ? 3 : text.length >= 9 ? 2 : 1
    const start = Math.min(
      text.length - blankLength,
      Math.max(2, Math.floor(text.length / 2) - 1)
    )
    const answer = text.slice(start, start + blankLength)
    return {
      type: 'fill',
      question: `${text.slice(0, start)}____${text.slice(start + blankLength)}`,
      answer,
      explanation: `完整知识点：${text}`,
      knowledge: text
    }
  }
  return {
    type: 'judge',
    question: `「${text}」是本次复习需要掌握的知识点。`,
    answer: '正确',
    explanation: `知识点：${text}`,
    knowledge: text
  }
}

/** 无 AI 时的兜底题库：错题优先，再按 feat 知识点随机挖空，最多 5 题 */
function buildRuleQuiz(pool, mistakeList) {
  const list = []
  const seen = new Set()

  for (const item of mistakeList.filter((entry) => !entry.mastered)) {
    const question = String(item.question || '').trim()
    if (!question || seen.has(question)) continue
    seen.add(question)
    const type = item.type === 'judge' ? 'judge' : 'fill'
    const answer =
      type === 'judge'
        ? /^(正确|对|是|true)$/i.test(item.answer)
          ? '正确'
          : '错误'
        : item.answer
    list.push({
      type,
      question,
      answer,
      explanation: item.explanation || item.reason || '',
      knowledge: item.knowledge || ''
    })
  }

  for (const point of shuffle(pool.map((entry) => entry.text))) {
    if (list.length >= 8) break
    if (seen.has(point)) continue
    seen.add(point)
    list.push(pointQuestion(point))
  }

  return shuffle(list)
    .slice(0, 5)
    .map((item, index) => normalizeQuestion(item, index, 'rule'))
}

/** 开始 / 换一批：优先 AI，失败自动退到规则模板，不把报错堆在界面上 */
async function startQuiz() {
  if (quizLoading.value) return
  if (!knowledgePool.value.length) {
    quizError.value = '还没有可复习的知识点：先完成番茄并填写 feat，或在错题本里补充知识点。'
    quizNotice.value = ''
    return
  }

  const ticket = (quizTicket += 1)
  quizLoading.value = true
  quizError.value = ''
  quizNotice.value = ''
  quiz.value = []

  try {
    if (aiStatus.value?.configured) {
      try {
        const points = knowledgePool.value.slice(0, 30).map((entry) => entry.text)
        const data = unwrapAi(await window.tomato.ai.generateQuiz({ points, count: 5 }))
        if (ticket !== quizTicket) return
        const questions = Array.isArray(data?.questions) ? data.questions : []
        if (!questions.length) throw new Error('AI 没有返回有效题目')
        quiz.value = questions.map((item, index) => normalizeQuestion(item, index, 'ai'))
        return
      } catch (error) {
        if (ticket !== quizTicket) return
        // 只保留一行说明，详细信息不刷屏
        quizNotice.value = `AI 出题不可用（${error?.message || '请求失败'}），已改用规则模板。`
      }
    } else {
      quizNotice.value = 'AI 未配置，本次使用规则模板出题。'
    }

    quiz.value = buildRuleQuiz(knowledgePool.value, mistakes.value)
    if (!quiz.value.length) {
      quizError.value = '暂时没有生成出题目，请补充知识点后重试。'
    }
  } finally {
    if (ticket === quizTicket) quizLoading.value = false
  }
}

/** 归一化文本：忽略大小写、空白与常见标点 */
function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。；、,.!?！？：:；;（）()【】\[\]"'“”‘’]/g, '')
}

function normalizeJudge(value) {
  const text = String(value || '').trim()
  if (/^(正确|对|是|true)$/i.test(text)) return '正确'
  if (/^(错误|错|否|false)$/i.test(text)) return '错误'
  return text
}

function submitQuestion(item) {
  if (item.submitted) return
  const raw = String(item.userAnswer || '').trim()
  if (!raw) {
    item.hint = item.type === 'judge' ? '请选择正确或错误' : '请先填写答案'
    return
  }

  item.hint = ''
  item.submitted = true
  if (item.type === 'judge') {
    item.isCorrect = normalizeJudge(raw) === normalizeJudge(item.answer)
    return
  }

  const user = normalizeText(raw)
  const expected = normalizeText(item.answer)
  // 填空允许「答案包含在完整回答里」，减少因为多写解释而判错
  item.isCorrect = user === expected || (expected.length >= 2 && user.includes(expected))
}

/** 答错后一键写入错题本 */
async function addToMistakes(item) {
  if (item.saved || !window.tomato?.ai) return
  try {
    const created = unwrapAi(
      await window.tomato.ai.addMistake({
        question: item.question,
        type: item.type,
        reason: `复习答错（我的答案：${String(item.userAnswer || '未作答').slice(0, 80)}）`,
        knowledge: item.knowledge,
        answer: item.answer,
        explanation: item.explanation
      })
    )
    item.saved = true
    item.savedId = created.id
    mistakes.value = [created, ...mistakes.value]
  } catch (error) {
    quizError.value = error?.message || '加入错题本失败'
  }
}

/* ------------------------------ 错题本 ------------------------------ */
function emptyMistakeForm() {
  return { question: '', type: 'short', knowledge: '', reason: '', answer: '', explanation: '' }
}

const mistakeForm = ref(emptyMistakeForm())
const mistakeSaving = ref(false)
const mistakeError = ref('')
const mistakeMessage = ref('')

function resetMistakeForm() {
  mistakeForm.value = emptyMistakeForm()
}

async function submitMistake() {
  if (mistakeSaving.value || !window.tomato?.ai) return
  mistakeError.value = ''
  mistakeMessage.value = ''

  const form = mistakeForm.value
  if (!form.question.trim()) {
    mistakeError.value = '请填写题目'
    return
  }
  if (!form.answer.trim()) {
    mistakeError.value = '请填写答案'
    return
  }

  mistakeSaving.value = true
  try {
    const created = unwrapAi(await window.tomato.ai.addMistake({ ...form }))
    mistakes.value = [created, ...mistakes.value.filter((item) => item.id !== created.id)]
    resetMistakeForm()
    mistakeMessage.value = '已加入错题本'
  } catch (error) {
    mistakeError.value = error?.message || '保存错题失败'
  } finally {
    mistakeSaving.value = false
  }
}

const editingId = ref('')
const editForm = ref(emptyMistakeForm())
const editSaving = ref(false)
const editError = ref('')

function startEdit(item) {
  editingId.value = item.id
  editError.value = ''
  editForm.value = {
    question: item.question,
    type: item.type,
    knowledge: item.knowledge,
    reason: item.reason,
    answer: item.answer,
    explanation: item.explanation
  }
}

function cancelEdit() {
  editingId.value = ''
  editError.value = ''
}

async function saveEdit(item) {
  if (editSaving.value || !window.tomato?.ai) return
  if (!editForm.value.question.trim() || !editForm.value.answer.trim()) {
    editError.value = '题目和答案不能为空'
    return
  }

  editSaving.value = true
  editError.value = ''
  try {
    const updated = unwrapAi(
      await window.tomato.ai.updateMistake({ id: item.id, patch: { ...editForm.value } })
    )
    mistakes.value = mistakes.value.map((entry) => (entry.id === updated.id ? updated : entry))
    editingId.value = ''
  } catch (error) {
    editError.value = error?.message || '保存失败'
  } finally {
    editSaving.value = false
  }
}

async function toggleMastered(item) {
  if (!window.tomato?.ai) return
  mistakeError.value = ''
  try {
    const updated = unwrapAi(
      await window.tomato.ai.updateMistake({
        id: item.id,
        patch: { mastered: !item.mastered }
      })
    )
    mistakes.value = mistakes.value
      .map((entry) => (entry.id === updated.id ? updated : entry))
      .sort((a, b) => {
        if (a.mastered !== b.mastered) return a.mastered ? 1 : -1
        return String(b.updatedAt).localeCompare(String(a.updatedAt))
      })
  } catch (error) {
    mistakeError.value = error?.message || '更新掌握状态失败'
  }
}

async function removeMistake(item) {
  if (!window.tomato?.ai) return
  const name = String(item.question || '').slice(0, 24)
  if (!window.confirm(`确定删除错题「${name}」吗？`)) return

  mistakeError.value = ''
  try {
    unwrapAi(await window.tomato.ai.removeMistake(item.id))
    mistakes.value = mistakes.value.filter((entry) => entry.id !== item.id)
  } catch (error) {
    mistakeError.value = error?.message || '删除错题失败'
  }
}

/* ------------------------------ 生命周期 ------------------------------ */
watch(
  () => props.active,
  (active) => {
    if (active) loadData()
  }
)

onMounted(() => {
  if (props.active) loadData()
})
</script>

<template>
  <section class="review-panel">
    <header class="panel-head">
      <div class="head-main">
        <p class="eyebrow">复习</p>
        <h2 class="panel-title">知识点回顾</h2>
        <p class="panel-sub">从番茄 feat 与错题本抽取知识点，随机生成填空 / 判断。</p>
      </div>

      <div class="head-right">
        <span class="status-chip" :class="{ on: aiStatus?.configured }">
          {{ aiStatus?.configured ? `已配置 · ${statusLabel}` : '未配置' }}
        </span>
        <div class="tab-group" role="tablist">
          <button
            type="button"
            class="tab-btn"
            :class="{ active: tab === 'review' }"
            @click="tab = 'review'"
          >
            每日复习
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ active: tab === 'mistakes' }"
            @click="tab = 'mistakes'"
          >
            错题本
            <span v-if="pendingMistakeCount" class="tab-count">{{ pendingMistakeCount }}</span>
          </button>
        </div>
      </div>
    </header>

    <div class="review-body">
      <p v-if="loading" class="line-muted">读取知识点与错题…</p>
      <p v-if="loadError" class="form-error">{{ loadError }}</p>

      <!-- ============================ 每日复习 ============================ -->
      <template v-if="tab === 'review'">
        <section class="pool-card">
          <div class="pool-stats">
            <span><strong>{{ poolCount }}</strong> 个知识点</span>
            <span class="dot">·</span>
            <span><strong>{{ pendingMistakeCount }}</strong> 道错题待掌握</span>
            <span v-if="answeredCount" class="pool-score">
              本轮已答 {{ answeredCount }} 题，答对 {{ correctCount }} 题
            </span>
          </div>
          <button
            type="button"
            class="btn-primary"
            :disabled="quizLoading || !poolCount"
            @click="startQuiz"
          >
            {{ quizLoading ? '出题中…' : quiz.length ? '换一批题' : '开始复习' }}
          </button>
        </section>

        <!-- 未配置时统一入口：既能去设置，也不阻塞规则模板复习 -->
        <section v-if="!aiStatus?.configured" class="ai-notice">
          <span class="notice-badge">未配置</span>
          <span class="notice-text">AI 未配置，本次先用规则模板出题。</span>
          <button type="button" class="settings-link" @click="goSettings">未配置，去设置</button>
        </section>

        <p v-if="quizNotice" class="notice-line">{{ quizNotice }}</p>
        <p v-if="quizError" class="form-error">{{ quizError }}</p>

        <div v-if="quiz.length" class="quiz-list">
          <article v-for="(item, index) in quiz" :key="item.key" class="quiz-card">
            <div class="quiz-head">
              <span class="type-badge">{{ item.type === 'judge' ? '判断' : '填空' }}</span>
              <span class="quiz-index">第 {{ index + 1 }} 题</span>
              <span v-if="item.knowledge" class="quiz-knowledge">{{ item.knowledge }}</span>
            </div>

            <p class="quiz-question">{{ item.question }}</p>

            <div v-if="!item.submitted" class="quiz-answer">
              <template v-if="item.type === 'judge'">
                <button
                  type="button"
                  class="judge-btn"
                  :class="{ picked: item.userAnswer === '正确' }"
                  @click="item.userAnswer = '正确'"
                >
                  正确
                </button>
                <button
                  type="button"
                  class="judge-btn"
                  :class="{ picked: item.userAnswer === '错误' }"
                  @click="item.userAnswer = '错误'"
                >
                  错误
                </button>
              </template>
              <input
                v-else
                v-model="item.userAnswer"
                type="text"
                class="answer-input"
                placeholder="填写缺失的内容"
                @keyup.enter="submitQuestion(item)"
              />
              <button type="button" class="btn-primary small" @click="submitQuestion(item)">
                提交
              </button>
            </div>

            <p v-if="item.hint" class="hint-line">{{ item.hint }}</p>

            <div
              v-if="item.submitted"
              class="quiz-feedback"
              :class="item.isCorrect ? 'ok' : 'bad'"
            >
              <p class="feedback-title">{{ item.isCorrect ? '答对了' : '答错了' }}</p>
              <p class="feedback-answer">正确答案：{{ item.answer }}</p>
              <p v-if="item.explanation" class="feedback-explanation">{{ item.explanation }}</p>
              <button
                v-if="!item.isCorrect && !item.saved"
                type="button"
                class="btn-ghost small"
                @click="addToMistakes(item)"
              >
                加入错题本
              </button>
              <span v-else-if="item.saved" class="saved-tag">已加入错题本</span>
            </div>
          </article>
        </div>

        <p v-else-if="!quizLoading && !quizError" class="empty-state">
          {{
            poolCount
              ? '点击「开始复习」随机抽取 5 道题；答错可以一键加入错题本。'
              : '还没有知识点：完成番茄时填写 feat，或在错题本里补充知识点。'
          }}
        </p>
      </template>

      <!-- ============================ 错题本 ============================ -->
      <template v-else>
        <!-- 手动录入 -->
        <section class="form-card">
          <h3 class="card-title">手动录入错题</h3>
          <p v-if="mistakeError" class="form-error">{{ mistakeError }}</p>
          <p v-if="mistakeMessage" class="form-message">{{ mistakeMessage }}</p>

          <label class="field">
            <span class="field-label">题目</span>
            <textarea
              v-model="mistakeForm.question"
              rows="2"
              placeholder="例如：TCP 三次握手的第二次握手发送了什么标志位？"
            ></textarea>
          </label>

          <div class="field-row">
            <label class="field">
              <span class="field-label">题型</span>
              <select v-model="mistakeForm.type">
                <option value="fill">填空</option>
                <option value="judge">判断</option>
                <option value="short">简答</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">相关知识点</span>
              <input v-model="mistakeForm.knowledge" type="text" placeholder="可选，用于复习抽题" />
            </label>
          </div>

          <label class="field">
            <span class="field-label">错误原因</span>
            <input v-model="mistakeForm.reason" type="text" placeholder="可选，例如：混淆了 SYN 与 ACK" />
          </label>

          <label class="field">
            <span class="field-label">答案</span>
            <textarea v-model="mistakeForm.answer" rows="2" placeholder="必填"></textarea>
          </label>

          <label class="field">
            <span class="field-label">解答 / 解析</span>
            <textarea v-model="mistakeForm.explanation" rows="2" placeholder="可选"></textarea>
          </label>

          <div class="row-actions">
            <button type="button" class="btn-primary" :disabled="mistakeSaving" @click="submitMistake">
              {{ mistakeSaving ? '保存中…' : '加入错题本' }}
            </button>
          </div>
        </section>

        <!-- 错题列表 -->
        <p v-if="!mistakes.length" class="empty-state">错题本还是空的，可以手动录入，或在复习页答错后一键加入。</p>

        <div v-else class="mistake-list">
          <article v-for="item in mistakes" :key="item.id" class="mistake-card">
            <div class="mistake-head">
              <span class="type-badge">{{ typeLabel(item.type) }}</span>
              <span class="mastered-chip" :class="{ on: item.mastered }">
                {{ item.mastered ? '已掌握' : '待掌握' }}
              </span>
              <span v-if="item.knowledge" class="quiz-knowledge">{{ item.knowledge }}</span>
            </div>

            <!-- 行内编辑 -->
            <div v-if="editingId === item.id" class="edit-box">
              <label class="field">
                <span class="field-label">题目</span>
                <textarea v-model="editForm.question" rows="2"></textarea>
              </label>

              <div class="field-row">
                <label class="field">
                  <span class="field-label">题型</span>
                  <select v-model="editForm.type">
                    <option value="fill">填空</option>
                    <option value="judge">判断</option>
                    <option value="short">简答</option>
                  </select>
                </label>
                <label class="field">
                  <span class="field-label">相关知识点</span>
                  <input v-model="editForm.knowledge" type="text" />
                </label>
              </div>

              <label class="field">
                <span class="field-label">错误原因</span>
                <input v-model="editForm.reason" type="text" />
              </label>

              <label class="field">
                <span class="field-label">答案</span>
                <textarea v-model="editForm.answer" rows="2"></textarea>
              </label>

              <label class="field">
                <span class="field-label">解答 / 解析</span>
                <textarea v-model="editForm.explanation" rows="2"></textarea>
              </label>

              <p v-if="editError" class="form-error">{{ editError }}</p>
              <div class="row-actions">
                <button type="button" class="btn-primary small" :disabled="editSaving" @click="saveEdit(item)">
                  {{ editSaving ? '保存中…' : '保存' }}
                </button>
                <button type="button" class="btn-ghost small" @click="cancelEdit">取消</button>
              </div>
            </div>

            <!-- 阅读态 -->
            <template v-else>
              <p class="mistake-question">{{ item.question }}</p>
              <p v-if="item.reason" class="mistake-line">
                <span class="line-label">错误原因</span>{{ item.reason }}
              </p>
              <p class="mistake-line"><span class="line-label">答案</span>{{ item.answer }}</p>
              <p v-if="item.explanation" class="mistake-line">
                <span class="line-label">解析</span>{{ item.explanation }}
              </p>

              <div class="row-actions">
                <button type="button" class="btn-ghost small" @click="startEdit(item)">编辑</button>
                <button type="button" class="btn-ghost small" @click="toggleMastered(item)">
                  {{ item.mastered ? '标记未掌握' : '标记已掌握' }}
                </button>
                <button type="button" class="btn-ghost small danger" @click="removeMistake(item)">
                  删除
                </button>
              </div>
            </template>
          </article>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.review-panel {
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

.head-main {
  min-width: 0;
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

.head-right {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 9px;
}

.status-chip {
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

.tab-group {
  display: flex;
  gap: 4px;
  padding: 3px;
  border-radius: 10px;
  background: var(--field-bg);
}

.tab-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  border-radius: 8px;
  font-size: 11.5px;
  color: var(--ink-soft);
  transition: background 0.15s ease, color 0.15s ease;
}

.tab-btn.active {
  background: #fff;
  color: var(--accent-ink);
  font-weight: 600;
  box-shadow: 0 2px 8px rgba(80, 50, 40, 0.1);
}

.tab-count {
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: var(--accent);
  color: #fff;
  font-size: 9.5px;
}

.review-body {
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

/* ------------------------------ 复习顶部 ------------------------------ */
.pool-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 13px 16px;
  border: 1px solid #f1e9e1;
  border-radius: 14px;
  background: #fffdfb;
}

.pool-stats {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.pool-stats strong {
  color: var(--ink);
  font-size: 14px;
  font-weight: 600;
}

.dot {
  color: #d3c6ba;
}

.pool-score {
  margin-left: 6px;
  color: var(--accent-ink);
}

.ai-notice {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 13px;
  border: 1px solid #f0e2d8;
  border-radius: 12px;
  background: #fdf7f2;
  font-size: 11px;
  color: var(--ink-soft);
}

.notice-badge {
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--accent);
  color: #fff;
  font-size: 9.5px;
  font-weight: 700;
}

.notice-text {
  flex: 1 1 auto;
  line-height: 1.55;
}

.settings-link {
  flex: 0 0 auto;
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.notice-line {
  padding: 7px 10px;
  border-radius: 8px;
  background: #fdf7f2;
  color: #9a6a45;
  font-size: 10.5px;
  line-height: 1.55;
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

/* ------------------------------ 题目卡片 ------------------------------ */
.quiz-list,
.mistake-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.quiz-card,
.mistake-card {
  padding: 13px 16px 14px;
  border: 1px solid #f1e9e1;
  border-radius: 14px;
  background: #fffdfb;
}

.quiz-head,
.mistake-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
}

.type-badge {
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 9.5px;
  font-weight: 700;
}

.quiz-index {
  font-size: 10px;
  color: #b3a69c;
}

.quiz-knowledge {
  margin-left: auto;
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10px;
  color: #a89b90;
}

.quiz-question,
.mistake-question {
  margin-top: 8px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink);
  word-break: break-word;
}

.quiz-answer {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}

.answer-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 8px 11px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: var(--field-bg);
  color: var(--ink);
  font-size: 12px;
  outline: none;
  transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.answer-input:focus {
  background: #fff;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.judge-btn {
  padding: 7px 18px;
  border-radius: 9px;
  background: var(--field-bg);
  color: var(--ink-soft);
  font-size: 12px;
  transition: background 0.15s ease, color 0.15s ease;
}

.judge-btn.picked {
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-weight: 600;
}

.hint-line {
  margin-top: 7px;
  font-size: 10.5px;
  color: #b23a30;
}

.quiz-feedback {
  margin-top: 10px;
  padding: 9px 12px;
  border-radius: 10px;
  font-size: 11px;
  line-height: 1.6;
}

.quiz-feedback.ok {
  background: #eaf5ec;
  color: #2f7a45;
}

.quiz-feedback.bad {
  background: #fdecea;
  color: #a2392f;
}

.feedback-title {
  font-size: 11.5px;
  font-weight: 600;
}

.feedback-answer {
  margin-top: 2px;
}

.feedback-explanation {
  margin-top: 2px;
  color: inherit;
  opacity: 0.85;
}

.quiz-feedback .btn-ghost {
  margin-top: 7px;
  background: #fff;
  color: #a2392f;
}

.saved-tag {
  display: inline-block;
  margin-top: 6px;
  font-size: 10.5px;
  font-weight: 600;
}

.empty-state {
  padding: 22px 16px;
  border: 1px dashed #e8ddd2;
  border-radius: 14px;
  text-align: center;
  font-size: 11.5px;
  line-height: 1.65;
  color: var(--ink-soft);
}

/* ------------------------------ 错题本 ------------------------------ */
.form-card {
  padding: 14px 16px 15px;
  border: 1px solid #f1e9e1;
  border-radius: 14px;
  background: #fffdfb;
}

.card-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink);
}

.field {
  display: block;
  margin-top: 11px;
}

.field:first-of-type {
  margin-top: 9px;
}

.field-label {
  display: block;
  margin-bottom: 5px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--ink-soft);
  letter-spacing: 0.03em;
}

.field input,
.field textarea,
.field select {
  width: 100%;
  padding: 8px 11px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: var(--field-bg);
  color: var(--ink);
  font-size: 12px;
  font-family: inherit;
  line-height: 1.55;
  outline: none;
  resize: vertical;
  transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.field input::placeholder,
.field textarea::placeholder {
  color: #b8aca2;
}

.field input:focus,
.field textarea:focus,
.field select:focus {
  background: #fff;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.field-row {
  display: grid;
  grid-template-columns: minmax(0, 160px) minmax(0, 1fr);
  gap: 12px;
}

.mastered-chip {
  padding: 2px 7px;
  border-radius: 5px;
  background: #f1ece7;
  color: #9d9084;
  font-size: 9.5px;
  font-weight: 600;
}

.mastered-chip.on {
  background: #eaf5ec;
  color: #2f7a45;
}

.mistake-line {
  margin-top: 5px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-soft);
  word-break: break-word;
}

.line-label {
  margin-right: 6px;
  color: #a89b90;
  font-size: 10.5px;
}

.edit-box {
  margin-top: 9px;
}

.row-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 11px;
}

.btn-primary,
.btn-ghost {
  padding: 8px 15px;
  border-radius: 9px;
  font-size: 12px;
  transition: background 0.15s ease, color 0.15s ease, filter 0.15s ease;
}

.btn-primary.small,
.btn-ghost.small {
  padding: 5px 11px;
  font-size: 11px;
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
</style>
