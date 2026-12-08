/**
 * 图片插入工具
 * - 粘贴 / 拖拽的图片通过 preload 暴露的 assets API 保存到本地 assets 目录；
 * - Markdown 中只写入 tomato-asset://local/<文件名> 引用；
 * - 单张图片上限 10MB，超限不保存，返回可读错误。
 */

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024

const EXT_BY_MIME = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp'
}

const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp'
}

function hasAssetBridge() {
  return Boolean(window.tomato?.assets)
}

/** 从 MIME 或文件名推断扩展名 */
function resolveExt(file) {
  const byMime = EXT_BY_MIME[String(file?.type || '').toLowerCase()]
  if (byMime) return byMime
  const match = /\.([a-z0-9]+)$/i.exec(file?.name || '')
  const ext = match ? match[1].toLowerCase() : ''
  return MIME_BY_EXT[ext] ? ext : ''
}

/** 保存一张图片，超过上限时抛出带 code 的错误 */
async function saveImageFile(file) {
  if (!file || !String(file.type || '').startsWith('image/')) {
    throw new Error('剪贴板中没有可用的图片')
  }
  if (file.size > MAX_IMAGE_BYTES) {
    const error = new Error('单张图片不能超过 10MB，未插入')
    error.code = 'TOO_LARGE'
    throw error
  }
  const ext = resolveExt(file)
  if (!ext) throw new Error('暂不支持该图片格式')

  const buffer = await file.arrayBuffer()
  const saved = await window.tomato.assets.saveImage(buffer, ext)
  if (!saved?.url) throw new Error('图片保存失败')
  return saved
}

/** 在光标处插入文本，并保持焦点；图片引用自动独立成行 */
export function insertMarkdown(textarea, text) {
  if (!textarea) return
  const start = textarea.selectionStart ?? textarea.value.length
  const end = textarea.selectionEnd ?? start
  const before = textarea.value.slice(0, start)
  const after = textarea.value.slice(end)
  const prefix = before && !before.endsWith('\n') ? '\n' : ''
  const suffix = after && !after.startsWith('\n') ? '\n' : ''
  const inserted = `${prefix}${text}${suffix}`

  textarea.value = `${before}${inserted}${after}`
  const cursor = before.length + inserted.length
  textarea.setSelectionRange(cursor, cursor)
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
  textarea.focus()
}

/** 把图片保存并插入为 Markdown 引用 */
export async function insertImageFile(textarea, file) {
  if (!textarea) return
  if (!hasAssetBridge()) throw new Error('当前环境不支持本地图片')
  const saved = await saveImageFile(file)
  const alt = String(file.name || '图片').replace(/[\[\]]/g, '')
  insertMarkdown(textarea, `![${alt}](${saved.url})`)
}

/** 从系统文件选择器选择图片并插入；用户取消时返回 false */
export async function pickAndInsertImage(textarea) {
  if (!textarea) return false
  if (!hasAssetBridge()) throw new Error('当前环境不支持本地图片')
  const saved = await window.tomato.assets.pickImage()
  if (!saved) return false
  insertMarkdown(textarea, `![图片](${saved.url})`)
  return true
}

/** 处理粘贴：只有剪贴板中含图片时才拦截默认行为 */
export async function handleImagePaste(event, textarea, onError) {
  if (!textarea) return false
  const items = Array.from(event.clipboardData?.items || [])
  const imageItem = items.find(
    (item) => item.kind === 'file' && String(item.type || '').startsWith('image/')
  )
  if (!imageItem) return false

  const file = imageItem.getAsFile()
  if (!file) return false
  event.preventDefault()

  try {
    await insertImageFile(textarea, file)
  } catch (error) {
    onError?.(error?.message || '图片插入失败')
  }
  return true
}

/** 处理拖拽：拖入图片文件时保存并插入 */
export async function handleImageDrop(event, textarea, onError) {
  if (!textarea) return false
  const files = Array.from(event.dataTransfer?.files || [])
  const file = files.find((item) => String(item.type || '').startsWith('image/'))
  if (!file) return false
  event.preventDefault()

  try {
    await insertImageFile(textarea, file)
  } catch (error) {
    onError?.(error?.message || '图片插入失败')
  }
  return true
}
