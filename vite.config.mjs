import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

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
  plugins: [vue()],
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
