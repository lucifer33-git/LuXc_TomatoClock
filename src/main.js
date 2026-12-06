/**
 * 渲染进程入口：创建 Vue 应用并挂载到 #app
 */
import { createApp } from 'vue'
import App from './App.vue'
import './styles/global.css'

createApp(App).mount('#app')
