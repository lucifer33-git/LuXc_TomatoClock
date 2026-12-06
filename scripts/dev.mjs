/**
 * 开发模式启动脚本
 * 作用：先以编程方式启动 Vite 开发服务器，拿到实际地址后再拉起 Electron。
 * 这样无需额外安装 concurrently / wait-on 等依赖，也能保证 Electron 不会早于服务器启动。
 */
import { createServer } from 'vite'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const server = await createServer({
  configFile: path.join(projectRoot, 'vite.config.mjs'),
  server: { host: '127.0.0.1' }
})

await server.listen()
server.printUrls()

// 优先使用 127.0.0.1 的本地地址，避免 IPv6 / DNS 解析差异
const devUrl = server.resolvedUrls?.local?.[0] || 'http://127.0.0.1:5173/'

const electronProcess = spawn(electron, ['.'], {
  cwd: projectRoot,
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_DEV_SERVER_URL: devUrl,
    ELECTRON_ENABLE_LOGGING: '1'
  }
})

let shuttingDown = false

/** 关闭 Vite 服务器并退出脚本 */
async function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  await server.close()
  process.exit(code)
}

electronProcess.on('close', (code) => shutdown(code ?? 0))
process.on('SIGINT', () => {
  electronProcess.kill()
  shutdown(0)
})
process.on('SIGTERM', () => {
  electronProcess.kill()
  shutdown(0)
})
