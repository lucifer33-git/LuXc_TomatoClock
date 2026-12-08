<script setup>
/**
 * 自定义标题栏
 * - 无边框窗口下提供拖拽区域与最小化 / 最大化 / 关闭按钮
 * - 所有窗口操作通过 preload 暴露的 IPC 完成，渲染进程不直接接触主进程能力
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'

// 版本号由 Vite 从 package.json 注入，避免标题栏写死版本
const appVersion = __APP_VERSION__

const isMaximized = ref(false)
const hasDesktopApi = typeof window !== 'undefined' && Boolean(window.tomato?.window)
let unsubscribe = null

onMounted(() => {
  if (!hasDesktopApi) return
  unsubscribe = window.tomato.window.onMaximizedChange((value) => {
    isMaximized.value = value
  })
})

onBeforeUnmount(() => {
  unsubscribe?.()
})

function minimize() {
  window.tomato?.window.minimize()
}

function toggleMaximize() {
  window.tomato?.window.toggleMaximize()
}

function closeWindow() {
  window.tomato?.window.close()
}

/** 双击标题栏空白处切换最大化，贴近 Windows 原生体验 */
function handleDoubleClick() {
  toggleMaximize()
}
</script>

<template>
  <header class="titlebar" @dblclick="handleDoubleClick">
    <div class="brand">
      <span class="brand-mark" aria-hidden="true"></span>
      <span class="brand-name">番茄钟</span>
      <span class="brand-version">v{{ appVersion }}</span>
    </div>

    <div class="window-actions" @dblclick.stop>
      <button class="win-btn" type="button" title="最小化" aria-label="最小化" @click="minimize">
        <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
          <path d="M2 5.5h7" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" />
        </svg>
      </button>

      <button
        class="win-btn"
        type="button"
        :title="isMaximized ? '还原' : '最大化'"
        :aria-label="isMaximized ? '还原窗口' : '最大化窗口'"
        @click="toggleMaximize"
      >
        <svg v-if="!isMaximized" width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
          <rect x="2.2" y="2.2" width="6.6" height="6.6" rx="1" stroke="currentColor" stroke-width="1.1" />
        </svg>
        <svg v-else width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
          <rect x="2" y="3.2" width="5.6" height="5.6" rx="0.9" stroke="currentColor" stroke-width="1.05" />
          <path d="M4.1 3.2V2.4c0-.5.4-.9.9-.9h3.4c.5 0 .9.4.9.9v3.4c0 .5-.4.9-.9.9h-.8" stroke="currentColor" stroke-width="1.05" stroke-linecap="round" />
        </svg>
      </button>

      <button
        class="win-btn win-close"
        type="button"
        title="关闭"
        aria-label="关闭窗口"
        @click="closeWindow"
      >
        <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
          <path d="M2.6 2.6l5.8 5.8M8.4 2.6L2.6 8.4" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" />
        </svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
.titlebar {
  flex: 0 0 46px;
  height: 46px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px 0 22px;
  color: #fff;
  /* 整条标题栏可拖动窗口 */
  -webkit-app-region: drag;
}

.brand {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* 用小圆点 + 绿叶子暗示番茄，不依赖图片资源 */
.brand-mark {
  position: relative;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.95);
  box-shadow: inset -1px -3px 0 rgba(0, 0, 0, 0.08);
}

.brand-mark::after {
  content: "";
  position: absolute;
  top: -3px;
  left: 4px;
  width: 6px;
  height: 5px;
  border-radius: 60% 40% 60% 40%;
  background: #b9eeda;
  transform: rotate(-22deg);
}

.brand-name {
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.brand-version {
  font-size: 10.5px;
  letter-spacing: 0.05em;
  opacity: 0.55;
}

.window-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  /* 按钮区域需要接收点击，不参与窗口拖拽 */
  -webkit-app-region: no-drag;
}

.win-btn {
  width: 42px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  color: rgba(255, 255, 255, 0.78);
  transition: background 0.15s ease, color 0.15s ease;
}

.win-btn:hover {
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
}

.win-close:hover {
  background: #e81123;
  color: #fff;
}
</style>
