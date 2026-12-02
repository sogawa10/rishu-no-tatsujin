import { createApp } from 'vue'
import { createPinia } from 'pinia'
// 共通スタイルは App.vue より先に読み込む（各部品の scoped スタイルで上書きできるように）
import './styles/theme.css'
import './styles/components.css'
import App from './App.vue'

createApp(App).use(createPinia()).mount('#app')
