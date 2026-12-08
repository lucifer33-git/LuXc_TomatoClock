<script setup>
/**
 * Markdown 渲染组件
 * - marked 负责把 Markdown 转成 HTML
 * - marked-katex-extension 支持 $...$ / $$...$$ 公式
 * - mermaid / markmap 两种围栏代码块按需动态加载，渲染成只读图表
 * - DOMPurify 做 XSS 清洗，允许用户写 HTML 但不会执行脚本
 * - 点击外部链接交给系统浏览器打开（通过 Electron 的 windowOpenHandler）
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { marked } from 'marked'
import markedKatex from 'marked-katex-extension'
import DOMPurify from 'dompurify'
import 'katex/dist/katex.min.css'

const props = defineProps({
  content: { type: String, default: '' }
})

// GFM 支持表格 / 任务列表；breaks 让单个换行也能成行，更符合随手记录的习惯
marked.setOptions({ gfm: true, breaks: true })
// throwOnError: false 让写错的公式原样显示，不影响其它内容渲染
marked.use(markedKatex({ throwOnError: false, nonStandard: false, output: 'htmlAndMathml' }))

const root = ref(null)

// DOMPurify 默认会去掉未知协议，这里显式放行本地图片使用的 tomato-asset:
const ALLOWED_URI_REGEXP =
  /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|tomato-asset):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i

/** 把 mermaid / markmap 围栏块抽成占位 div，后续异步渲染，避免阻塞正文 */
function extractDiagramBlocks(markdown) {
  const lines = String(markdown || '').split('\n')
  const output = []
  const blocks = []

  for (let index = 0; index < lines.length; index += 1) {
    const fence = /^\s*```(mermaid|markmap)\s*$/i.exec(lines[index])
    if (!fence) {
      output.push(lines[index])
      continue
    }

    const lang = fence[1].toLowerCase()
    const code = []
    index += 1
    while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
      code.push(lines[index])
      index += 1
    }
    blocks.push({ lang, code: code.join('\n') })
    // 占位 div 前后补空行，避免被 marked 当成 HTML 块把后续公式 / 文本一起吞掉
    output.push('', `<div class="mmd-block" data-mm-index="${blocks.length - 1}"></div>`, '')
  }

  return { markdown: output.join('\n'), blocks }
}

const parsed = computed(() => {
  if (!props.content) return { html: '', blocks: [] }
  const { markdown, blocks } = extractDiagramBlocks(props.content)
  const raw = marked.parse(markdown)
  const html = DOMPurify.sanitize(raw, {
    USE_PROFILES: { html: true, mathMl: true },
    ALLOWED_URI_REGEXP
  })
  return { html, blocks }
})

/** 渲染后的链接交给系统浏览器，避免应用内直接跳转 */
function handleClick(event) {
  const anchor = event.target.closest('a')
  if (!anchor) return
  const href = anchor.getAttribute('href') || ''
  event.preventDefault()
  if (/^https?:\/\//i.test(href)) window.open(href, '_blank')
}

/* ------------------------- 图表：按需动态加载 ------------------------- */

let mermaidModule = null
let mermaidInitialized = false
let markmapModules = null
let markmapStyleInjected = false

function loadMermaid() {
  if (!mermaidModule) {
    mermaidModule = import('mermaid').then((module) => module.default)
  }
  return mermaidModule
}

function loadMarkmap() {
  if (!markmapModules) {
    markmapModules = Promise.all([import('markmap-lib'), import('markmap-view')])
  }
  return markmapModules
}

async function getMermaid() {
  const mermaid = await loadMermaid()
  if (!mermaidInitialized) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      htmlLabels: false,
      theme: 'base',
      fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
      themeVariables: {
        primaryColor: '#fdeeea',
        primaryTextColor: '#3b2f2a',
        primaryBorderColor: '#e0a99f',
        lineColor: '#b9a79c',
        secondaryColor: '#f6f1eb',
        tertiaryColor: '#fffaf5'
      },
      flowchart: { htmlLabels: false, curve: 'basis' },
      sequence: { useMaxWidth: true },
      mindmap: { padding: 12 }
    })
    mermaidInitialized = true
  }
  return mermaid
}

let renderToken = 0
const markmaps = []

function destroyMarkmaps() {
  markmaps.splice(0).forEach((instance) => {
    try {
      instance.destroy()
    } catch {
      // 实例可能已随 DOM 卸载，忽略销毁异常
    }
  })
}

function showDiagramError(node, message) {
  node.innerHTML = ''
  const tip = document.createElement('div')
  tip.className = 'mmd-error'
  tip.textContent = message
  node.appendChild(tip)
}

async function renderMermaid(node, code, token) {
  node.innerHTML = '<span class="mmd-loading">图表渲染中…</span>'
  try {
    const mermaid = await getMermaid()
    const id = `mmd-${token}-${Math.random().toString(36).slice(2, 8)}`
    const { svg } = await mermaid.render(id, code)
    if (token !== renderToken || !node.isConnected) return

    // mermaid 已关闭 htmlLabels，这里只保留 SVG 白名单，不再放开 HTML / foreignObject
    const clean = DOMPurify.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: true }
    })
    node.innerHTML = clean

    const svgElement = node.querySelector('svg')
    if (svgElement) {
      svgElement.removeAttribute('height')
      svgElement.style.maxWidth = '100%'
      svgElement.style.height = 'auto'
    }
  } catch (error) {
    if (token !== renderToken || !node.isConnected) return
    showDiagramError(node, `图表渲染失败：${error?.message || '请检查语法'}`)
  }
}

/** markmap 节点内容是 HTML，渲染前统一再清洗一遍 */
function sanitizeMarkmapTree(node) {
  if (!node) return
  if (typeof node.content === 'string') {
    node.content = DOMPurify.sanitize(node.content, {
      USE_PROFILES: { html: true },
      ALLOWED_URI_REGEXP
    })
  }
  if (Array.isArray(node.children)) node.children.forEach(sanitizeMarkmapTree)
}

function injectMarkmapStyle(css) {
  if (markmapStyleInjected || !css) return
  const style = document.createElement('style')
  style.dataset.markmap = 'true'
  style.textContent = css
  document.head.appendChild(style)
  markmapStyleInjected = true
}

async function renderMarkmap(node, code, token) {
  node.innerHTML = '<span class="mmd-loading">导图渲染中…</span>'
  try {
    const [lib, view] = await loadMarkmap()
    injectMarkmapStyle(view.globalCSS)

    const transformer = new lib.Transformer()
    const { root: tree } = transformer.transform(code)
    sanitizeMarkmapTree(tree)

    if (token !== renderToken || !node.isConnected) return

    node.innerHTML = ''
    node.classList.add('mmd-markmap')
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('class', 'mmd-markmap-svg')
    node.appendChild(svg)

    const instance = view.Markmap.create(
      svg,
      {
        autoFit: true,
        duration: 0,
        maxWidth: 280,
        initialExpandLevel: 3,
        paddingX: 10
      },
      tree
    )
    markmaps.push(instance)
  } catch (error) {
    if (token !== renderToken || !node.isConnected) return
    showDiagramError(node, `思维导图渲染失败：${error?.message || '请检查语法'}`)
  }
}

/** 正文更新后重新渲染图表；用 token 丢弃过期的异步结果 */
function renderDiagrams() {
  const token = (renderToken += 1)
  destroyMarkmaps()

  const host = root.value
  if (!host) return

  const blocks = parsed.value.blocks
  if (!blocks.length) return

  host.querySelectorAll('.mmd-block[data-mm-index]').forEach((node) => {
    const block = blocks[Number(node.dataset.mmIndex)]
    if (!block) return
    if (block.lang === 'mermaid') renderMermaid(node, block.code, token)
    else renderMarkmap(node, block.code, token)
  })
}

watch(() => props.content, renderDiagrams, { flush: 'post' })
onMounted(renderDiagrams)
onBeforeUnmount(() => {
  renderToken += 1
  destroyMarkmaps()
})
</script>

<template>
  <div ref="root" class="markdown-body" @click="handleClick" v-html="parsed.html"></div>
</template>

<style scoped>
.markdown-body {
  font-size: 13.5px;
  line-height: 1.75;
  color: var(--ink);
  word-break: break-word;
}

.markdown-body :deep(h1),
.markdown-body :deep(h2),
.markdown-body :deep(h3),
.markdown-body :deep(h4) {
  margin: 1.1em 0 0.45em;
  font-weight: 600;
  line-height: 1.35;
  letter-spacing: 0.01em;
}

.markdown-body :deep(h1:first-child),
.markdown-body :deep(h2:first-child),
.markdown-body :deep(h3:first-child) {
  margin-top: 0;
}

.markdown-body :deep(h1) {
  font-size: 20px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--line);
}

.markdown-body :deep(h2) {
  font-size: 17px;
}

.markdown-body :deep(h3) {
  font-size: 15px;
}

.markdown-body :deep(p) {
  margin: 0.6em 0;
}

.markdown-body :deep(ul),
.markdown-body :deep(ol) {
  margin: 0.55em 0;
  padding-left: 1.5em;
}

.markdown-body :deep(li) {
  margin: 0.18em 0;
}

.markdown-body :deep(li::marker) {
  color: var(--accent);
}

.markdown-body :deep(a) {
  color: var(--accent-ink);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.markdown-body :deep(strong) {
  font-weight: 600;
}

.markdown-body :deep(blockquote) {
  margin: 0.8em 0;
  padding: 6px 12px;
  border-left: 3px solid var(--accent);
  border-radius: 0 8px 8px 0;
  background: var(--accent-soft);
  color: var(--ink-soft);
}

.markdown-body :deep(code) {
  padding: 1px 5px;
  border-radius: 5px;
  background: #f1ebe4;
  font-family: "Cascadia Code", Consolas, "Courier New", monospace;
  font-size: 12px;
}

.markdown-body :deep(pre) {
  margin: 0.8em 0;
  padding: 12px 14px;
  border-radius: 10px;
  background: #f6f1eb;
  overflow-x: auto;
}

.markdown-body :deep(pre code) {
  padding: 0;
  background: transparent;
  font-size: 12px;
  line-height: 1.6;
}

.markdown-body :deep(table) {
  width: 100%;
  margin: 0.8em 0;
  border-collapse: collapse;
  font-size: 12.5px;
}

.markdown-body :deep(th),
.markdown-body :deep(td) {
  padding: 6px 9px;
  border: 1px solid var(--line);
  text-align: left;
}

.markdown-body :deep(th) {
  background: #f6f1eb;
  font-weight: 600;
}

.markdown-body :deep(hr) {
  margin: 1.1em 0;
  border: none;
  border-top: 1px solid var(--line);
}

.markdown-body :deep(img) {
  max-width: 100%;
  border-radius: 10px;
}

.markdown-body :deep(input[type="checkbox"]) {
  margin-right: 5px;
  accent-color: var(--accent);
}

/* KaTeX：行内公式保持与文字对齐，块级公式允许横向滚动 */
.markdown-body :deep(.katex) {
  font-size: 1.04em;
}

.markdown-body :deep(.katex-display) {
  margin: 0.8em 0;
  padding: 2px 0;
  overflow-x: auto;
  overflow-y: hidden;
}

/* mermaid / markmap 占位与图表容器 */
.markdown-body :deep(.mmd-block) {
  margin: 0.9em 0;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #fdfbf9;
  overflow-x: auto;
}

.markdown-body :deep(.mmd-block svg) {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
}

.markdown-body :deep(.mmd-block.mmd-markmap) {
  height: 280px;
  padding: 4px;
  overflow: hidden;
}

.markdown-body :deep(.mmd-markmap-svg) {
  width: 100%;
  height: 100%;
}

.markdown-body :deep(.mmd-loading) {
  display: inline-block;
  padding: 6px 2px;
  font-size: 12px;
  color: var(--ink-soft);
}

.markdown-body :deep(.mmd-error) {
  padding: 8px 10px;
  border-radius: 8px;
  background: #fdeeea;
  color: #a63b30;
  font-size: 12px;
  line-height: 1.6;
}
</style>
