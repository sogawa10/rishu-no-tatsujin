import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

// 結合テスト（tests/）の設定
export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.js'],
  },
})
