/**
 * 渲染层 AI 调用辅助
 * - preload 的 AI 接口统一返回 { ok, data } / { ok:false, error }；
 * - 这里负责解包并把错误转成可读 Error，界面只需 try/catch；
 * - 不接触 key，所有请求都在主进程完成。
 */

export function unwrapAi(response) {
  if (response && response.ok) return response.data
  const error = new Error(response?.error?.message || 'AI 请求失败')
  error.code = response?.error?.code || 'UNKNOWN'
  throw error
}

export async function getAiStatus() {
  if (!window.tomato?.ai) {
    return {
      configured: false,
      source: 'none',
      model: '',
      configPath: '',
      message: '当前环境不支持 AI'
    }
  }
  return unwrapAi(await window.tomato.ai.getStatus())
}

/** AI 配置来源的中文说明 */
export function aiSourceLabel(status) {
  if (!status?.configured) return '未配置'
  if (status.source === 'env') return '环境变量'
  if (status.source === 'file') return '本地配置文件'
  return '已配置'
}

/**
 * 配置文件的展示标签。
 * 只取路径最后两段（应用目录名 / 文件名），避免把用户名与完整盘符展示在界面上；
 * 路径本身由主进程通过 app.getPath('userData') 动态生成，这里仅做展示裁剪。
 */
export function aiConfigLabel(status) {
  const full = String(status?.configPath || '')
  const parts = full.split(/[\\/]/).filter(Boolean)
  const fileName = parts.length ? parts[parts.length - 1] : 'ai-config.json'
  const dirName = parts.length > 1 ? parts[parts.length - 2] : ''
  return dirName ? `${dirName} / ${fileName}` : fileName
}
