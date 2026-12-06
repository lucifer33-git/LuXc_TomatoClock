<script setup>
/**
 * 左侧图标导航
 * - 专注：沉浸氛围页（圆环进度 + 今日统计），不重复展示倒计时数字
 * - 日志：日历与番茄卡片，切换过来时才占据主区域
 *
 * 导航只负责抛出自定义事件，当前视图由 App.vue 统一管理。
 */
const props = defineProps({
  active: { type: String, default: 'log' } // focus | log
})

const emit = defineEmits(['change'])

/** 导航项：图标在模板内用内联 SVG 绘制，避免额外的图片资源 */
const items = [
  { key: 'focus', label: '专注' },
  { key: 'log', label: '日志' }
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

      <!-- 日志：带勾选行的清单 -->
      <svg v-else width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <rect x="3.2" y="3.2" width="13.6" height="13.6" rx="3" stroke="currentColor" stroke-width="1.5" />
        <path d="M6.6 8h6.8M6.6 11.4h6.8M6.6 14.8h4.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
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
