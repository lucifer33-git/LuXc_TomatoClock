'use strict'

/**
 * 预加载脚本
 * 通过 contextBridge 向渲染进程暴露最小化、必要的白名单 API。
 * 渲染进程无法直接使用 Node.js / fs，所有文件操作都由主进程完成。
 */

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('tomato', {
  /** 标记当前运行在桌面容器中，渲染层可用于能力判断 */
  isDesktop: true,

  /** 日志记录相关接口 */
  records: {
    getDay: (dateKey) => ipcRenderer.invoke('records:get-day', dateKey),
    getDays: (dateKeys) => ipcRenderer.invoke('records:get-days', dateKeys),
    listDays: () => ipcRenderer.invoke('records:list-days'),
    listFeats: () => ipcRenderer.invoke('records:list-feats'),
    getSummary: (todayKey) => ipcRenderer.invoke('records:get-summary', todayKey),
    add: (payload) => ipcRenderer.invoke('records:add', payload),
    update: (payload) => ipcRenderer.invoke('records:update', payload),
    remove: (payload) => ipcRenderer.invoke('records:remove', payload)
  },

  /**
   * 隐式 AI Agent
   * 渲染层只传业务参数，key 与网络请求都留在主进程；
   * 所有方法返回 { ok, data } 或 { ok:false, error:{code,message} }。
   */
  ai: {
    getStatus: () => ipcRenderer.invoke('ai:get-status'),
    getConfig: () => ipcRenderer.invoke('ai:get-config'),
    saveConfig: (payload) => ipcRenderer.invoke('ai:save-config', payload),
    clearConfig: () => ipcRenderer.invoke('ai:clear-config'),
    testConnection: (payload) => ipcRenderer.invoke('ai:test-connection', payload),
    parsePlan: (payload) => ipcRenderer.invoke('ai:parse-plan', payload),
    analyzeRecord: (payload) => ipcRenderer.invoke('ai:analyze-record', payload),
    getAnalysis: (payload) => ipcRenderer.invoke('ai:get-analysis', payload),
    dailySummary: (payload) => ipcRenderer.invoke('ai:daily-summary', payload),
    getDailySummary: (date) => ipcRenderer.invoke('ai:get-daily-summary', date),
    generateQuiz: (payload) => ipcRenderer.invoke('ai:generate-quiz', payload),
    listMistakes: () => ipcRenderer.invoke('ai:list-mistakes'),
    addMistake: (payload) => ipcRenderer.invoke('ai:add-mistake', payload),
    updateMistake: (payload) => ipcRenderer.invoke('ai:update-mistake', payload),
    removeMistake: (id) => ipcRenderer.invoke('ai:remove-mistake', id)
  },

  /** 每日计划：按天读取 / 覆盖保存，与 records 完全分离 */
  plans: {
    getDay: (dateKey) => ipcRenderer.invoke('plans:get-day', dateKey),
    getDays: (dateKeys) => ipcRenderer.invoke('plans:get-days', dateKeys),
    saveDay: (dateKey, items) => ipcRenderer.invoke('plans:save-day', dateKey, items),
    listLongTerm: () => ipcRenderer.invoke('plans:list-long-term'),
    saveLongTerm: (payload) => ipcRenderer.invoke('plans:save-long-term', payload),
    removeLongTerm: (id) => ipcRenderer.invoke('plans:remove-long-term', id),
    longTermInvestment: () => ipcRenderer.invoke('plans:long-term-investment')
  },

  /** 自定义标题栏的窗口控制 */
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    /**
     * 监听最大化状态变化
     * @param {(maximized: boolean) => void} callback
     * @returns {() => void} 取消监听函数
     */
    onMaximizedChange: (callback) => {
      const listener = (_event, maximized) => callback(Boolean(maximized))
      ipcRenderer.on('window:maximized', listener)
      return () => ipcRenderer.removeListener('window:maximized', listener)
    }
  },

  /** 系统通知 */
  notify: (payload) => ipcRenderer.invoke('app:notify', payload),

  /** 图片资源：保存粘贴/拖入的图片，或从系统文件选择器导入 */
  assets: {
    /**
     * @param {ArrayBuffer} data 图片二进制
     * @param {string} ext 扩展名，如 png
     * @returns {Promise<{ name: string, url: string, size: number }>}
     */
    saveImage: (data, ext) => ipcRenderer.invoke('assets:save-image', data, ext),
    /** @returns {Promise<{ name: string, url: string, size: number } | null>} */
    pickImage: () => ipcRenderer.invoke('assets:pick-image')
  }
})
