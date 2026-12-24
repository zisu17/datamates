import { defineConfig } from 'vite'

// Tauri와 기존 macOS 앱이 ui/index.html을 공유한다. 추가 기능은 /studio/에서만 읽는다.
export default defineConfig({
  build: {
    target: ['safari16', 'chrome110'],
    cssCodeSplit: false,
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      input: 'src/main.tsx',
      output: { entryFileNames: 'studio.js', assetFileNames: 'studio.[ext]' },
    },
  },
})
