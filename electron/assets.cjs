'use strict'

/**
 * 图片资源存储（运行在 Electron 主进程）
 *
 * - 所有图片保存在 <userData>/data/assets 下，Markdown 中只记录
 *   tomato-asset://local/<文件名> 引用，不写入 base64，避免把记录文件撑大；
 * - 单张图片上限 10MB，超限直接拒绝，不做压缩；
 * - 只允许常见位图扩展名，自定义协议也只读取该目录内的白名单文件。
 */

const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

const MAX_ASSET_BYTES = 10 * 1024 * 1024

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp'
}

const ASSET_URL_PATTERN = /tomato-asset:\/\/(?:local|assets)\/([A-Za-z0-9._-]+)/g
const SAFE_NAME_PATTERN = /^[A-Za-z0-9._-]+$/

/** 把 'png' / '.PNG' 之类的输入归一化为 '.png'；不在白名单时抛错 */
function normalizeExt(value) {
  const ext = `.${String(value || '').replace(/^\.+/, '').toLowerCase()}`
  if (!MIME_BY_EXT[ext]) {
    throw new Error('不支持的图片格式，仅支持 PNG / JPG / GIF / WebP / BMP')
  }
  return ext
}

/** 根据扩展名解析；非法时返回 null（用于只读解析，不抛错） */
function resolveExt(value) {
  const ext = `.${String(value || '').replace(/^\.+/, '').toLowerCase()}`
  return MIME_BY_EXT[ext] ? ext : null
}

class AssetStore {
  constructor(dir) {
    this.dir = dir
  }

  async init() {
    await fs.mkdir(this.dir, { recursive: true })
    // 记录 assets 目录的真实路径，读取时用于确认文件没有越界
    this.realDir = await fs.realpath(this.dir)
  }

  _assertSize(size) {
    if (!Number.isFinite(size) || size <= 0) throw new Error('图片内容为空')
    if (size > MAX_ASSET_BYTES) throw new Error('单张图片不能超过 10MB，未保存')
  }

  _target(ext) {
    return path.join(this.dir, `${Date.now().toString(36)}-${crypto.randomUUID()}${ext}`)
  }

  /** 保存渲染进程粘贴/拖入的图片数据 */
  async saveBuffer(data, ext) {
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data)
    this._assertSize(buffer.length)
    const safeExt = normalizeExt(ext)
    const filePath = this._target(safeExt)
    await fs.writeFile(filePath, buffer)
    return this._result(filePath, buffer.length)
  }

  /** 从系统文件选择器导入图片（原图复制，不压缩） */
  async importFile(sourcePath) {
    const stat = await fs.stat(sourcePath)
    this._assertSize(stat.size)
    const safeExt = normalizeExt(path.extname(sourcePath))
    const filePath = this._target(safeExt)
    await fs.copyFile(sourcePath, filePath)
    return this._result(filePath, stat.size)
  }

  _result(filePath, size) {
    const name = path.basename(filePath)
    return { name, url: `tomato-asset://local/${name}`, size }
  }

  /**
   * 解析 protocol.handle 收到的 URL
   * 只接受 tomato-asset://local/<白名单文件名>，并确保路径没有越界。
   */
  resolve(url) {
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      return null
    }
    if (parsed.protocol !== 'tomato-asset:') return null
    if (parsed.hostname !== 'local' && parsed.hostname !== 'assets') return null

    let name
    try {
      name = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''))
    } catch {
      return null
    }
    if (!name || !SAFE_NAME_PATTERN.test(name)) return null

    const ext = resolveExt(path.extname(name))
    if (!ext) return null

    const filePath = path.join(this.dir, name)
    const relative = path.relative(this.dir, filePath)
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null

    return { filePath, mime: MIME_BY_EXT[ext] }
  }

  /** 读取图片内容；文件不存在、为符号链接或越界时返回 null */
  async read(url) {
    const target = this.resolve(url)
    if (!target) return null
    try {
      // 先 lstat 拒绝符号链接，再用 realpath 确认最终路径仍在 assets 目录内
      const stats = await fs.lstat(target.filePath)
      if (!stats.isFile() || stats.isSymbolicLink()) return null
      const realPath = await fs.realpath(target.filePath)
      const baseDir = this.realDir || this.dir
      const relative = path.relative(baseDir, realPath)
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null
      const data = await fs.readFile(realPath)
      return { data, mime: target.mime }
    } catch {
      return null
    }
  }

  /** 删除 Markdown 中引用到的全部本地图片（用于删除记录时清理） */
  async removeByMarkdown(markdown) {
    const text = String(markdown || '')
    const names = new Set()
    for (const match of text.matchAll(ASSET_URL_PATTERN)) {
      if (SAFE_NAME_PATTERN.test(match[1])) names.add(match[1])
    }
    await Promise.all(
      [...names].map((name) =>
        fs.rm(path.join(this.dir, name), { force: true }).catch(() => {})
      )
    )
  }
}

module.exports = { AssetStore, MAX_ASSET_BYTES }
