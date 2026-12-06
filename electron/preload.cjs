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
    listDays: () => ipcRenderer.invoke('records:list-days'),
    getSummary: (todayKey) => ipcRenderer.invoke('records:get-summary', todayKey),
    add: (payload) => ipcRenderer.invoke('records:add', payload),
    update: (payload) => ipcRenderer.invoke('records:update', payload),
    remove: (payload) => ipcRenderer.invoke('records:remove', payload)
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
  notify: (payload) => ipcRenderer.invoke('app:notify', payload)
})
