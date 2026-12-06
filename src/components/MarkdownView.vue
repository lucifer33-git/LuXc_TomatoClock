<script setup>
/**
 * Markdown 渲染组件
 * - marked 负责把 Markdown 转成 HTML
 * - DOMPurify 做 XSS 清洗，允许用户写 HTML 但不会执行脚本
 * - 点击外部链接交给系统浏览器打开（通过 Electron 的 windowOpenHandler）
 */
import { computed } from 'vue'
import { marked } from 'marked'
import DOMPurify from 'dompurify'

const props = defineProps({
  content: { type: String, default: '' }
})

// GFM 支持表格 / 任务列表；breaks 让单个换行也能成行，更符合随手记录的习惯
marked.setOptions({ gfm: true, breaks: true })

const html = computed(() => {
  if (!props.content) return ''
  const raw = marked.parse(props.content)
  return DOMPurify.sanitize(raw, { USE_PROFILES: { html: true } })
})

/** 渲染后的链接交给系统浏览器，避免应用内直接跳转 */
function handleClick(event) {
  const anchor = event.target.closest('a')
  if (!anchor) return
  const href = anchor.getAttribute('href') || ''
  event.preventDefault()
  if (/^https?:\/\//i.test(href)) window.open(href, '_blank')
}
</script>

<template>
  <div class="markdown-body" @click="handleClick" v-html="html"></div>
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
</style>
