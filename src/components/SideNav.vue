<script setup>
/**
 * 左侧图标导航
 * - 专注：沉浸氛围页（圆环进度 + 今日统计），不重复展示倒计时数字
 * - 计划：按天安排时间段
 * - 日志：日历与番茄卡片，切换过来时才占据主区域
 * - 数据：计划 vs 实际的统计与趋势
 * - 复习：知识点抽题与错题本
 * - 设置：手动填写 AI 的 Key / Base URL / 模型
 *
 * 导航只负责抛出自定义事件，当前视图由 App.vue 统一管理。
 */
const props = defineProps({
  active: { type: String, default: 'log' } // focus | plan | log | data | review | settings
})

const emit = defineEmits(['change'])

/** 导航项：图标在模板内用内联 SVG 绘制，避免额外的图片资源 */
const items = [
  { key: 'focus', label: '专注' },
  { key: 'plan', label: '计划' },
  { key: 'log', label: '日志' },
  { key: 'data', label: '数据' },
  { key: 'review', label: '复习' },
  { key: 'settings', label: '设置' }
]

function change(key) {
  if (key === props.active) return
  emit('change', key)
}
</script>

<template>
  <nav class="side-nav" aria-label="主导航">
    <button
      v-for="item in items"
      :key="item.key"
      type="button"
      class="nav-item"
      :class="{ active: active === item.key }"
      :aria-current="active === item.key ? 'page' : undefined"
      @click="change(item.key)"
    >
      <!-- 专注：同心圆靶心 -->
      <svg
        v-if="item.key === 'focus'"
        width="20"
        height="20"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="10" cy="10" r="7.2" stroke="currentColor" stroke-width="1.5" />
        <circle cx="10" cy="10" r="3.1" stroke="currentColor" stroke-width="1.5" />
        <circle cx="10" cy="10" r="1.1" fill="currentColor" />
      </svg>

      <!-- 计划：带日期的日历 -->
      <svg
        v-else-if="item.key === 'plan'"
        width="20"
        height="20"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
      >
        <rect x="3.2" y="4.4" width="13.6" height="12.4" rx="3" stroke="currentColor" stroke-width="1.5" />
        <path d="M3.2 8.2h13.6" stroke="currentColor" stroke-width="1.5" />
        <path d="M6.9 3v2.6M13.1 3v2.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
        <circle cx="7.6" cy="11.7" r="1.15" fill="currentColor" />
      </svg>

      <!-- 日志：带勾选行的清单 -->
      <svg
        v-else-if="item.key === 'log'"
        width="20"
        height="20"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
      >
        <rect x="3.2" y="3.2" width="13.6" height="13.6" rx="3" stroke="currentColor" stroke-width="1.5" />
        <path d="M6.6 8h6.8M6.6 11.4h6.8M6.6 14.8h4.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      </svg>

      <!-- 数据：柱状趋势 -->
      <svg
        v-else-if="item.key === 'data'"
        width="20"
        height="20"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
      >
        <rect x="4.2" y="10.4" width="2.6" height="5.4" rx="1" fill="currentColor" opacity="0.65" />
        <rect x="8.7" y="6.2" width="2.6" height="9.6" rx="1" fill="currentColor" />
        <rect x="13.2" y="8.6" width="2.6" height="7.2" rx="1" fill="currentColor" opacity="0.8" />
      </svg>

      <!-- 复习：翻开的书本 -->
      <svg
        v-else-if="item.key === 'review'"
        width="20"
        height="20"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M10 5.2C8.6 4 6.7 3.6 4.2 4v11c2.5-.4 4.4 0 5.8 1.2 1.4-1.2 3.3-1.6 5.8-1.2V4c-2.5-.4-4.4 0-5.8 1.2Z"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linejoin="round"
        />
        <path d="M10 5.4v10.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      </svg>

      <!-- 设置：齿轮 -->
      <svg v-else width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <circle cx="10" cy="10" r="2.6" stroke="currentColor" stroke-width="1.5" />
        <path
          d="M10 3.2v1.6M10 15.2v1.6M16.8 10h-1.6M4.8 10H3.2M14.8 5.2l-1.1 1.1M6.3 13.7l-1.1 1.1M14.8 14.8l-1.1-1.1M6.3 6.3 5.2 5.2"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
      </svg>

      <span class="nav-label">{{ item.label }}</span>
    </button>
  </nav>
</template>

<style scoped>
.side-nav {
  flex: 0 0 64px;
  width: 64px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 4px;
  -webkit-app-region: no-drag;
}

.nav-item {
  width: 100%;
  height: 62px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border-radius: 15px;
  color: rgba(255, 255, 255, 0.78);
  transition: background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
}

.nav-item:hover {
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}

/* 选中态用白色胶囊，与纯色背景形成清晰但克制的对比 */
.nav-item.active {
  background: rgba(255, 255, 255, 0.95);
  color: var(--accent-ink);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.14);
}

.nav-item.active:hover {
  background: #fff;
}

.nav-label {
  font-size: 10.5px;
  font-weight: 500;
  letter-spacing: 0.04em;
}
</style>
