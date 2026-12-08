import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'

const packageJson = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
)

/**
 * 内容安全策略：
 * - 生产构建移除 script-src 的 'unsafe-inline'，并补 object-src / base-uri / frame-src 限制；
 * - style-src 保留 'unsafe-inline'：Vue 的动态 :style 与 mermaid SVG 内联样式需要它；
 * - 只有开发模式才注入 Vite 开发服务器地址，生产页面不包含任何本地端口。
 */
const DEV_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: tomato-asset:; font-src 'self' data:; connect-src 'self' ws://127.0.0.1:5173 ws://localhost:5173 http://127.0.0.1:5173 http://localhost:5173; object-src 'none'; base-uri 'none'; frame-src 'none'"
const PROD_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: tomato-asset:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'"

/** 把 index.html 中的 CSP 占位符替换为当前模式对应的策略 */
function cspPlugin() {
  return {
    name: 'tomato-csp',
    transformIndexHtml(html, context) {
      return html.replace('__APP_CSP__', context.server ? DEV_CSP : PROD_CSP)
    }
  }
}

/**
 * Vite 配置
 * 说明：
 * 1. 渲染层源码统一放在 src/ 下（入口为 src/index.html），
 *    避免覆盖仓库根目录中保留的旧版单文件 index.html；
 * 2. base 使用相对路径，保证打包后 Electron 以 file:// 加载资源时路径正确；
 * 3. 产物输出到 dist/renderer，供 electron-builder 一并打包。
 */
export default defineConfig({
  root: fileURLToPath(new URL('./src', import.meta.url)),
  base: './',
  plugins: [vue(), cspPlugin()],
  define: {
    // 标题栏版本号从 package.json 注入，升级版本时无需再改组件
    __APP_VERSION__: JSON.stringify(packageJson.version)
  },
  server: {
    port: 5173,
    strictPort: true
  },
  build: {
    outDir: fileURLToPath(new URL('./dist/renderer', import.meta.url)),
    emptyOutDir: true,
    // 桌面端不需要 sourcemap，减小安装包体积
    sourcemap: false
  }
})
