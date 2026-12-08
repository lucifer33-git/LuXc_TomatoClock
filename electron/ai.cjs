'use strict'

/**
 * 隐式 AI Agent（Electron 主进程）
 *
 * 安全约束：
 * 1. API Key 只从环境变量或用户数据目录下的 ai-config.json 读取，绝不写死在代码里；
 * 2. key 不返回渲染层、不写日志、不拼进错误信息；错误信息统一做脱敏；
 * 3. 请求带超时，失败时抛出带 code 的可读错误，由界面降级处理；
 * 4. 所有 AI 结果先做结构校验再落盘，避免脏数据进入计划 / 复盘 / 错题本。
 */

const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

const DEFAULT_BASE_URL = 'https://api.openai.com/v1'
const AI_TIMEOUT_MS = 30000
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

const ALIGNMENTS = ['符合', '部分符合', '偏离', '无计划']
const VERDICTS = ['有效', '部分有效', '效果有限']
const MISTAKE_TYPES = ['fill', 'judge', 'short']
const MAX_LONG_TERM_GOAL = 2000

/** 只显示 key 的尾号；太短的 key 直接打码，避免设置页暴露完整内容 */
function maskKeyTail(apiKey) {
  const value = String(apiKey || '')
  if (!value) return ''
  if (value.length < 12) return '****'
  return value.slice(-4)
}

class AiError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AiError'
    this.code = code
  }
}

/** 截断并去掉首尾空白，避免把超长内容写进提示词或文件 */
function cleanString(value, maxLength) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLength)
}

function cleanList(value, maxItems, maxLength) {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => cleanString(item, maxLength))
    .filter(Boolean)
    .slice(0, maxItems)
}

/** 从 AI 返回的文本中提取 JSON（兼容 ```json 围栏与前后解释文字） */
function extractJson(text) {
  const raw = String(text || '').trim()
  if (!raw) throw new AiError('PARSE_ERROR', 'AI 没有返回内容')

  const unfenced = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()

  try {
    return JSON.parse(unfenced)
  } catch {
    // 继续尝试截取第一个 { 到最后一个 }
  }

  const start = unfenced.indexOf('{')
  const end = unfenced.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(unfenced.slice(start, end + 1))
    } catch {
      // 落到下面统一报错
    }
  }
  throw new AiError('PARSE_ERROR', 'AI 返回的内容不是有效 JSON，请重试')
}

function timeToMinutes(value) {
  if (!TIME_PATTERN.test(String(value || ''))) return null
  const [hours, minutes] = String(value).split(':').map(Number)
  return hours * 60 + minutes
}

/** 计划条目：非法时间直接丢弃；预计番茄数缺失时按档位自动估算 */
function normalizePlanItems(rawItems, focusMinutes) {
  const tier = Number(focusMinutes) > 0 ? Number(focusMinutes) : 25
  const list = Array.isArray(rawItems) ? rawItems : []
  return list
    .map((raw) => {
      const start = cleanString(raw?.start, 5)
      const end = cleanString(raw?.end, 5)
      const startMinutes = timeToMinutes(start)
      const endMinutes = timeToMinutes(end)
      if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) return null

      const manual = Math.round(Number(raw?.plannedPomodoros))
      const planned =
        Number.isFinite(manual) && manual > 0
          ? Math.min(24, manual)
          : Math.max(1, Math.ceil((endMinutes - startMinutes) / tier))

      return {
        start,
        end,
        title: cleanString(raw?.title, 120),
        plannedPomodoros: planned
      }
    })
    .filter(Boolean)
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, 30)
}

/** 是否是真实存在的日期键（排除 2026-02-31 这类非法日期） */
function isValidDateKey(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return false
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}` === value
}

/** 日期加减天数，返回 YYYY-MM-DD */
function addDays(dateKey, days) {
  const date = new Date(`${dateKey}T00:00:00`)
  date.setDate(date.getDate() + days)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * 归一化 AI 返回的长期计划草稿。
 * - 日期缺失或非法时用当天 / 60 天后兜底；
 * - 里程碑必须有合法日期与描述，按日期升序；
 * - 标题缺失时用用户原话截断，保证预览永远可编辑。
 */
function normalizeLongTerm(raw, date, fallbackText) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const fallback = cleanString(fallbackText, MAX_LONG_TERM_GOAL)

  let startDate = cleanString(source.startDate, 10)
  if (!isValidDateKey(startDate)) startDate = date

  let endDate = cleanString(source.endDate, 10)
  if (!isValidDateKey(endDate) || endDate < startDate) endDate = addDays(startDate, 60)

  const milestones = (Array.isArray(source.milestones) ? source.milestones : [])
    .map((item) => {
      const milestoneDate = cleanString(item?.date, 10)
      const description = cleanString(item?.description ?? item?.title, 200)
      if (!isValidDateKey(milestoneDate) || !description) return null
      return { date: milestoneDate, description, done: Boolean(item?.done) }
    })
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 20)

  return {
    title: cleanString(source.title, 120) || cleanString(fallback, 60) || '未命名长期计划',
    startDate,
    endDate,
    goal: cleanString(source.goal, MAX_LONG_TERM_GOAL) || fallback,
    milestones,
    status: '进行中',
    note: cleanString(source.note, 200)
  }
}

class AiService {
  constructor(userDataDir) {
    this.configFile = path.join(userDataDir, 'ai-config.json')
    this.dataDir = path.join(userDataDir, 'data', 'ai')
    this.analysesFile = path.join(this.dataDir, 'analyses.json')
    this.summariesFile = path.join(this.dataDir, 'summaries.json')
    this.mistakesFile = path.join(this.dataDir, 'mistakes.json')
    this.writeQueue = Promise.resolve()
  }

  async init() {
    await fs.mkdir(this.dataDir, { recursive: true })
  }

  /* ---------------------------- 配置与状态 ---------------------------- */

  async _readConfigFile() {
    try {
      const raw = await fs.readFile(this.configFile, 'utf8')
      const data = JSON.parse(raw)
      return data && typeof data === 'object' ? data : {}
    } catch {
      return {}
    }
  }

  /**
   * 环境变量优先，本地配置文件兜底。
   * 这里只在主进程内部使用，返回的对象包含 key，不能直接发给渲染层。
   */
  async _resolveConfig() {
    const env = {
      apiKey: cleanString(process.env.OPENAI_API_KEY, 4000),
      baseUrl: cleanString(process.env.OPENAI_BASE_URL, 500),
      model: cleanString(process.env.OPENAI_MODEL, 200)
    }
    const file = await this._readConfigFile()
    const fileConfig = {
      apiKey: cleanString(file.apiKey ?? file.OPENAI_API_KEY, 4000),
      baseUrl: cleanString(file.baseUrl ?? file.OPENAI_BASE_URL, 500),
      model: cleanString(file.model ?? file.OPENAI_MODEL, 200)
    }

    const apiKey = env.apiKey || fileConfig.apiKey
    const model = env.model || fileConfig.model
    const baseUrlRaw = env.baseUrl || fileConfig.baseUrl || DEFAULT_BASE_URL
    const baseUrl = baseUrlRaw.replace(/\/+$/, '')
    const source = env.apiKey ? 'env' : fileConfig.apiKey ? 'file' : 'none'

    return { apiKey, model, baseUrl, source }
  }

  /** 给渲染层的状态：绝不包含 key */
  async getStatus() {
    const config = await this._resolveConfig()
    const configured = Boolean(config.apiKey && config.model && /^https?:\/\//i.test(config.baseUrl))
    let baseUrlHost = ''
    try {
      baseUrlHost = new URL(config.baseUrl).host
    } catch {
      baseUrlHost = ''
    }
    return {
      configured,
      source: configured ? config.source : 'none',
      model: configured ? config.model : '',
      baseUrlHost,
      configPath: this.configFile,
      message: configured
        ? ''
        : 'AI 未配置：请设置 OPENAI_API_KEY / OPENAI_MODEL（可选 OPENAI_BASE_URL），或在用户数据目录创建 ai-config.json。'
    }
  }

  /** 设置页需要的配置摘要：可以展示 key 尾号，但永远不返回完整 key */
  async getConfigSummary() {
    const envKey = cleanString(process.env.OPENAI_API_KEY, 4000)
    const envModel = cleanString(process.env.OPENAI_MODEL, 200)
    const envBaseUrl = cleanString(process.env.OPENAI_BASE_URL, 500)
    const file = await this._readConfigFile()
    const fileKey = cleanString(file.apiKey ?? file.OPENAI_API_KEY, 4000)
    const fileConfig = {
      hasKey: Boolean(fileKey),
      keyTail: maskKeyTail(fileKey),
      model: cleanString(file.model ?? file.OPENAI_MODEL, 200),
      baseUrl: cleanString(file.baseUrl ?? file.OPENAI_BASE_URL, 500)
    }
    const status = await this.getStatus()

    return {
      ...status,
      configPath: this.configFile,
      env: {
        keyPresent: Boolean(envKey),
        model: envModel,
        baseUrl: envBaseUrl
      },
      file: fileConfig
    }
  }

  /**
   * 保存本地配置。
   * - apiKey 留空表示沿用已保存的 key；
   * - 环境变量始终优先，保存后若存在 OPENAI_API_KEY，实际仍以环境变量为准。
   */
  async saveConfig(payload = {}) {
    const incomingKey = typeof payload.apiKey === 'string' ? payload.apiKey.trim() : ''
    const baseUrl = cleanString(payload.baseUrl, 500).replace(/\/+$/, '')
    const model = cleanString(payload.model, 200)

    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) {
      throw new AiError('VALIDATION', 'Base URL 需要以 http:// 或 https:// 开头')
    }

    await this._enqueue(async () => {
      // 读取旧 key 与写入新配置放在同一个队列任务里，避免并发保存时互相覆盖
      const existing = await this._readConfigFile()
      const existingKey = cleanString(existing.apiKey ?? existing.OPENAI_API_KEY, 4000)
      const apiKey = incomingKey || existingKey
      const tempFile = `${this.configFile}.${process.pid}.${Date.now()}.tmp`
      await fs.writeFile(
        tempFile,
        JSON.stringify({ apiKey, baseUrl, model }, null, 2),
        { encoding: 'utf8', mode: 0o600 }
      )
      await fs.rename(tempFile, this.configFile)
    })

    return this.getConfigSummary()
  }

  /** 清除本地配置文件；环境变量仍然可以继续提供配置 */
  async clearConfig() {
    await this._enqueue(() => fs.rm(this.configFile, { force: true }))
    return this.getConfigSummary()
  }

  /**
   * 测试连接：优先使用已生效的 key（环境变量 / 本地文件），
   * Base URL 与模型可以先用表单里未保存的值。
   */
  async testConnection(payload = {}) {
    const resolved = await this._resolveConfig()
    const providedKey = typeof payload.apiKey === 'string' ? payload.apiKey.trim() : ''
    const apiKey = resolved.apiKey || providedKey
    const baseUrl = cleanString(payload.baseUrl, 500).replace(/\/+$/, '') || resolved.baseUrl
    const model = cleanString(payload.model, 200) || resolved.model

    if (!apiKey || !model) {
      throw new AiError('NOT_CONFIGURED', '请先填写 API Key 与模型名')
    }
    if (!/^https?:\/\//i.test(baseUrl)) {
      throw new AiError('VALIDATION', 'Base URL 需要以 http:// 或 https:// 开头')
    }

    const startedAt = Date.now()
    await this._chat([{ role: 'user', content: '只回复 OK' }], {
      maxTokens: 8,
      timeoutMs: 15000,
      temperature: 0,
      overrideConfig: { apiKey, baseUrl, model }
    })
    return { latencyMs: Date.now() - startedAt, model }
  }

  _safe(message, apiKey) {
    let text = String(message || '')
    if (apiKey) text = text.split(apiKey).join('***')
    return text.slice(0, 500)
  }

  /* ------------------------------ 网络请求 ------------------------------ */

  async _chat(messages, options = {}) {
    const resolved = await this._resolveConfig()
    // 测试连接允许传入尚未保存的配置；其余场景保持环境变量 / 文件配置
    const overrides = options.overrideConfig || {}
    const config = {
      ...resolved,
      ...(overrides.apiKey ? { apiKey: overrides.apiKey } : {}),
      ...(overrides.baseUrl ? { baseUrl: overrides.baseUrl } : {}),
      ...(overrides.model ? { model: overrides.model } : {})
    }
    if (!config.apiKey || !config.model) {
      throw new AiError('NOT_CONFIGURED', 'AI 未配置，请先设置 API Key 与模型名')
    }
    if (!/^https?:\/\//i.test(config.baseUrl)) {
      throw new AiError('NOT_CONFIGURED', 'AI Base URL 需要以 http:// 或 https:// 开头')
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), options.timeoutMs || AI_TIMEOUT_MS)
    const url = `${config.baseUrl}/chat/completions`

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`
        },
        body: JSON.stringify({
          model: config.model,
          messages,
          temperature: options.temperature ?? 0.2,
          max_tokens: options.maxTokens ?? 1200
        }),
        signal: controller.signal
      })

      if (!response.ok) {
        let detail = ''
        try {
          detail = cleanString(await response.text(), 300)
        } catch {
          detail = ''
        }
        const suffix = detail ? `：${this._safe(detail, config.apiKey)}` : ''
        throw new AiError('HTTP_ERROR', `AI 服务返回 ${response.status}${suffix}`)
      }

      const data = await response.json()
      const message = data?.choices?.[0]?.message?.content
      const content = Array.isArray(message)
        ? message.map((part) => part?.text || '').join('')
        : String(message || '')
      if (!content.trim()) throw new AiError('EMPTY_RESPONSE', 'AI 没有返回内容')
      return content
    } catch (error) {
      if (error instanceof AiError) {
        // 统一脱敏后再抛出，避免 key 出现在界面或日志
        throw new AiError(error.code, this._safe(error.message, config.apiKey))
      }
      if (error?.name === 'AbortError') {
        throw new AiError('TIMEOUT', 'AI 请求超时，请稍后重试')
      }
      const message = this._safe(error?.message || error, config.apiKey)
      throw new AiError('NETWORK', `无法连接 AI 服务：${message}`)
    } finally {
      clearTimeout(timer)
    }
  }

  async _chatJson(messages, options) {
    const content = await this._chat(messages, options)
    return extractJson(content)
  }

  /* ---------------------------- 文件读写 ---------------------------- */

  _enqueue(task) {
    const result = this.writeQueue.then(task, task)
    this.writeQueue = result.catch(() => {})
    return result
  }

  async _readJson(file, fallback) {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('[ai] 读取数据失败:', error.code || 'UNKNOWN')
      return fallback
    }
  }

  async _writeJson(file, data) {
    const tempFile = `${file}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tempFile, JSON.stringify(data, null, 2), 'utf8')
    await fs.rename(tempFile, file)
  }

  /* ------------------------------ 计划解析 ------------------------------ */

  async parsePlan({ text, date, focusMinutes }) {
    if (!isValidDateKey(String(date || ''))) {
      throw new AiError('VALIDATION', '计划日期格式不正确')
    }
    const description = cleanString(text, 4000)
    if (!description) throw new AiError('VALIDATION', '请先描述当天安排或长期目标')

    const system = [
      '你是番茄钟的计划解析器。先判断用户描述是「单日时间安排」还是「跨天长期目标」，再把两种解释都整理成 JSON。',
      '只输出 JSON，不要解释。输出格式：',
      '{"kind":"daily|long-term","daily":{"date":"YYYY-MM-DD","items":[{"start":"HH:mm","end":"HH:mm","title":"事项","plannedPomodoros":2}],"note":"可选说明"},"longTerm":{"title":"目标标题","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD","goal":"目标描述","milestones":[{"date":"YYYY-MM-DD","description":"阶段里程碑"}],"note":"可选说明"}}',
      `kind 的判断：出现今天 / 明天 / 上午几点到几点等单日时间点，用 daily；出现「两个月内 / 每周 / 月底 / 长期 / 学完 / 完成某个项目」等跨天目标，用 long-term。`,
      `daily.date 固定为 ${date}。时间使用 24 小时制，结束必须晚于开始；无法确定具体时间的时间段不要输出，不要编造。`,
      `longTerm 的日期使用 YYYY-MM-DD；用户没有明确结束日期时按描述合理估算，默认 ${addDays(date, 60)}。milestones 按日期升序，最多 20 个；没有明确阶段时可以返回空数组。`,
      `预计番茄数按每段时长除以 ${focusMinutes || 25} 分钟向上取整，最少 1，最多 24。`,
      '即使 kind 已经确定，也尽量同时给出 daily 和 longTerm 两种解释，方便用户手动改判；明显不适用的一类可以留空，但不要编造具体时间或日期。',
      'title 不超过 120 字，goal 不超过 2000 字，里程碑描述不超过 200 字。'
    ].join('\n')

    const raw = await this._chatJson(
      [
        { role: 'system', content: system },
        { role: 'user', content: description }
      ],
      { maxTokens: 1800 }
    )

    const dailySource = raw?.daily && typeof raw.daily === 'object' ? raw.daily : raw
    const dailyItems = normalizePlanItems(dailySource?.items, focusMinutes)
    const daily = {
      date,
      items: dailyItems,
      note: cleanString(dailySource?.note ?? raw?.note, 200)
    }
    const longTerm = normalizeLongTerm(raw?.longTerm, date, description)

    const rawKind = String(raw?.kind || '').toLowerCase()
    let kind = rawKind.includes('long') || rawKind.includes('长期') ? 'long-term' : 'daily'

    // AI 可能把长期目标误判为 daily：如果每日时间段为空但长期部分有里程碑，自动纠正类型
    if (kind === 'daily' && !dailyItems.length) {
      const hasLongTermContent =
        Array.isArray(raw?.longTerm?.milestones) && raw.longTerm.milestones.length > 0
      if (hasLongTermContent) kind = 'long-term'
    }

    // 每日部分为空时不在这里抛错，交给界面展示空预览并允许用户改判 / 手动补充
    return {
      kind,
      daily,
      longTerm,
      // 兼容旧的每日计划字段，避免其它调用方读取不到
      date,
      items: daily.items,
      note: daily.note
    }
  }

  /* ------------------------------ 番茄复盘 ------------------------------ */

  async analyzeRecord({ date, record, planItems }) {
    if (!DATE_PATTERN.test(String(date || '')) || !record?.id) {
      throw new AiError('VALIDATION', '复盘参数不完整')
    }
    const summary = cleanString(record.summary, 200)
    const feats = cleanList(record.feats, 30, 120)
    if (!summary && !feats.length) {
      throw new AiError('VALIDATION', '这个番茄还没有简介或 feat，暂时无法复盘')
    }

    const plan = (Array.isArray(planItems) ? planItems : []).map((item) => ({
      start: item.start,
      end: item.end,
      title: item.title || ''
    }))

    const system = [
      '你是番茄钟的学习复盘助手。根据一次番茄的简介、feat 列表和当天计划，生成结构化的中文复盘。',
      '只输出 JSON，不要解释。',
      '输出格式：{"knowledge":["知识点"],"alignment":"符合|部分符合|偏离|无计划","reason":"判断理由","comment":"简短点评"}',
      'knowledge 最多 8 条，每条一句话；reason 说明实际内容与计划的对应关系；comment 控制在 100 字内。',
      '如果当天没有任何计划时间段，alignment 使用「无计划」。'
    ].join('\n')

    const user = JSON.stringify({ date, summary, feats, plan }, null, 2)
    const raw = await this._chatJson(
      [
        { role: 'system', content: system },
        { role: 'user', content: user }
      ],
      { maxTokens: 900 }
    )

    const alignment = ALIGNMENTS.includes(raw?.alignment) ? raw.alignment : '部分符合'
    const entry = {
      date,
      recordId: String(record.id),
      summary,
      knowledge: cleanList(raw?.knowledge, 8, 120),
      alignment,
      reason: cleanString(raw?.reason, 300),
      comment: cleanString(raw?.comment, 300),
      updatedAt: new Date().toISOString()
    }

    await this._saveAnalysis(entry)
    return entry
  }

  async _saveAnalysis(entry) {
    return this._enqueue(async () => {
      const store = await this._readJson(this.analysesFile, { version: 1, entries: {} })
      const entries = store.entries && typeof store.entries === 'object' ? store.entries : {}
      entries[`${entry.date}:${entry.recordId}`] = entry
      await this._writeJson(this.analysesFile, { version: 1, entries })
    })
  }

  async getAnalysis(date, recordId) {
    if (!DATE_PATTERN.test(String(date || '')) || !recordId) return null
    const store = await this._readJson(this.analysesFile, { entries: {} })
    return store.entries?.[`${date}:${recordId}`] || null
  }

  async getAnalyses(date) {
    if (!DATE_PATTERN.test(String(date || ''))) return []
    const store = await this._readJson(this.analysesFile, { entries: {} })
    return Object.values(store.entries || {}).filter((entry) => entry.date === date)
  }

  /* ---------------------------- 今日学习评估 ---------------------------- */

  async dailySummary({ date, records, planItems, analyses }) {
    if (!DATE_PATTERN.test(String(date || ''))) {
      throw new AiError('VALIDATION', '日期格式不正确')
    }
    if (!Array.isArray(records) || !records.length) {
      throw new AiError('VALIDATION', '今天还没有番茄记录，暂时无法评估')
    }

    const system = [
      '你是番茄钟的学习效果评估助手。根据今天的计划、实际完成的番茄和逐条复盘，判断「今日学习是否有效」。',
      '只输出 JSON，不要解释。',
      '输出格式：{"verdict":"有效|部分有效|效果有限","effective":true,"evidence":["依据"],"comment":"简短结论"}',
      'evidence 最多 5 条，每条一句话，必须来自实际记录；comment 控制在 80 字内。'
    ].join('\n')

    const payload = {
      date,
      plan: (planItems || []).map((item) => ({
        start: item.start,
        end: item.end,
        title: item.title || '',
        plannedPomodoros: item.plannedPomodoros
      })),
      records: records.map((record) => ({
        summary: record.summary,
        feats: record.feats || [],
        durationMinutes: record.durationMinutes
      })),
      analyses: (analyses || []).map((entry) => ({
        summary: entry.summary,
        knowledge: entry.knowledge,
        alignment: entry.alignment,
        comment: entry.comment
      }))
    }

    const raw = await this._chatJson(
      [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify(payload, null, 2) }
      ],
      { maxTokens: 900 }
    )

    const verdict = VERDICTS.includes(raw?.verdict) ? raw.verdict : '部分有效'
    const entry = {
      date,
      verdict,
      effective: typeof raw?.effective === 'boolean' ? raw.effective : verdict === '有效',
      evidence: cleanList(raw?.evidence, 5, 200),
      comment: cleanString(raw?.comment, 300),
      recordCount: records.length,
      updatedAt: new Date().toISOString()
    }

    await this._enqueue(async () => {
      const store = await this._readJson(this.summariesFile, { version: 1, entries: {} })
      const entries = store.entries && typeof store.entries === 'object' ? store.entries : {}
      entries[date] = entry
      await this._writeJson(this.summariesFile, { version: 1, entries })
    })

    return entry
  }

  async getDailySummary(date) {
    if (!DATE_PATTERN.test(String(date || ''))) return null
    const store = await this._readJson(this.summariesFile, { entries: {} })
    return store.entries?.[date] || null
  }

  /* ------------------------------ 复习出题 ------------------------------ */

  async generateQuiz({ points, count }) {
    const list = cleanList(points, 30, 120)
    if (!list.length) throw new AiError('VALIDATION', '知识点为空，无法出题')
    const total = Math.min(10, Math.max(1, Number(count) || 5))

    const system = [
      '你是番茄钟的复习出题助手。根据用户提供的知识点生成中文复习题。',
      '只输出 JSON，不要解释。',
      '输出格式：{"questions":[{"type":"fill","question":"题干","answer":"答案","explanation":"解析","knowledge":"对应知识点"}]}',
      'type 只能是 fill（填空）或 judge（判断）。',
      'fill 的 question 用 ____ 表示空格，answer 填写需要补全的文字；judge 的 answer 只能是「正确」或「错误」。',
      `共生成 ${total} 道题，题目要覆盖给定的知识点，难度适中。`
    ].join('\n')

    const raw = await this._chatJson(
      [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify({ points: list }, null, 2) }
      ],
      { maxTokens: 1600, temperature: 0.5 }
    )

    const questions = (Array.isArray(raw?.questions) ? raw.questions : [])
      .map((item) => {
        const type = item?.type === 'judge' ? 'judge' : item?.type === 'fill' ? 'fill' : ''
        const question = cleanString(item?.question, 500)
        let answer = cleanString(item?.answer, 300)
        if (!type || !question || !answer) return null
        if (type === 'judge') {
          answer = /^(正确|true|对|是)$/i.test(answer) ? '正确' : '错误'
        }
        return {
          type,
          question,
          answer,
          explanation: cleanString(item?.explanation, 500),
          knowledge: cleanString(item?.knowledge || list[0], 200)
        }
      })
      .filter(Boolean)
      .slice(0, total)

    if (!questions.length) {
      throw new AiError('PARSE_ERROR', 'AI 没有生成有效题目')
    }
    return { questions }
  }

  /* ---------------------------- 失效与清理 ---------------------------- */

  async invalidateRecord(date, recordId) {
    return this._enqueue(async () => {
      const store = await this._readJson(this.analysesFile, null)
      const entries = store?.entries
      if (entries && Object.prototype.hasOwnProperty.call(entries, `${date}:${recordId}`)) {
        delete entries[`${date}:${recordId}`]
        await this._writeJson(this.analysesFile, { version: 1, entries })
      }

      const summaryStore = await this._readJson(this.summariesFile, null)
      if (summaryStore?.entries && Object.prototype.hasOwnProperty.call(summaryStore.entries, date)) {
        delete summaryStore.entries[date]
        await this._writeJson(this.summariesFile, { version: 1, entries: summaryStore.entries })
      }
    })
  }

  async invalidateSummary(date) {
    return this._enqueue(async () => {
      const store = await this._readJson(this.summariesFile, null)
      if (store?.entries && Object.prototype.hasOwnProperty.call(store.entries, date)) {
        delete store.entries[date]
        await this._writeJson(this.summariesFile, { version: 1, entries: store.entries })
      }
    })
  }

  /* ------------------------------ 错题本 ------------------------------ */

  _normalizeMistake(raw) {
    const type = MISTAKE_TYPES.includes(raw?.type) ? raw.type : 'short'
    return {
      id: String(raw?.id || ''),
      question: cleanString(raw?.question, 500),
      type,
      reason: cleanString(raw?.reason, 300),
      knowledge: cleanString(raw?.knowledge, 120),
      answer: cleanString(raw?.answer, 500),
      explanation: cleanString(raw?.explanation, 500),
      mastered: Boolean(raw?.mastered),
      createdAt: cleanString(raw?.createdAt, 40),
      updatedAt: cleanString(raw?.updatedAt, 40)
    }
  }

  async listMistakes() {
    const store = await this._readJson(this.mistakesFile, { version: 1, items: [] })
    const items = Array.isArray(store.items) ? store.items.map((item) => this._normalizeMistake(item)) : []
    return items
      .filter((item) => item.id && item.question)
      .sort((a, b) => {
        if (a.mastered !== b.mastered) return a.mastered ? 1 : -1
        return String(b.updatedAt).localeCompare(String(a.updatedAt))
      })
  }

  /** 错题写入：调用方必须已在串行队列内，避免读改写并发丢失 */
  async _saveMistakes(items) {
    return this._writeJson(this.mistakesFile, { version: 1, items })
  }

  async addMistake(payload) {
    const question = cleanString(payload?.question, 500)
    const answer = cleanString(payload?.answer, 500)
    if (!question) throw new AiError('VALIDATION', '题目不能为空')
    if (!answer) throw new AiError('VALIDATION', '答案不能为空')

    const now = new Date().toISOString()
    const item = this._normalizeMistake({
      ...payload,
      id: crypto.randomUUID(),
      question,
      answer,
      mastered: false,
      createdAt: now,
      updatedAt: now
    })

    // 读取、追加、写回整体放进同一个队列任务，避免并发新增时只保留最后一条
    return this._enqueue(async () => {
      const store = await this._readJson(this.mistakesFile, { version: 1, items: [] })
      const items = Array.isArray(store.items) ? store.items : []
      items.push(item)
      await this._saveMistakes(items)
      return item
    })
  }

  async updateMistake(payload) {
    const id = String(payload?.id || '')
    if (!id) throw new AiError('VALIDATION', '缺少错题 id')

    // 读取、合并、写回整体串行，避免与新增 / 删除并发时互相覆盖
    return this._enqueue(async () => {
      const store = await this._readJson(this.mistakesFile, { version: 1, items: [] })
      const items = Array.isArray(store.items) ? store.items : []
      const index = items.findIndex((item) => item.id === id)
      if (index < 0) throw new AiError('NOT_FOUND', '错题不存在')

      const current = this._normalizeMistake(items[index])
      const patch = payload?.patch && typeof payload.patch === 'object' ? payload.patch : {}
      const merged = this._normalizeMistake({
        ...current,
        ...patch,
        id,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString()
      })
      if (!merged.question || !merged.answer) {
        throw new AiError('VALIDATION', '题目和答案不能为空')
      }
      items[index] = merged
      await this._saveMistakes(items)
      return merged
    })
  }

  async removeMistake(id) {
    const key = String(id || '')
    if (!key) throw new AiError('VALIDATION', '缺少错题 id')

    // 读取、过滤、写回整体串行，避免与其它错题操作并发时丢写
    return this._enqueue(async () => {
      const store = await this._readJson(this.mistakesFile, { version: 1, items: [] })
      const items = Array.isArray(store.items) ? store.items : []
      const next = items.filter((item) => item.id !== key)
      await this._saveMistakes(next)
      return { removed: items.length !== next.length }
    })
  }
}

module.exports = { AiService, AiError }
