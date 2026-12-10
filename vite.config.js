import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { localApiPlugin } from './vite-local-api-plugin.js'

// https://vite.dev/config/
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/chess/' : '/',
  plugins: [react(), tailwindcss(), localApiPlugin()],
  build: {
    rollupOptions: {
      output: {
        // Split large vendor libraries out of the app chunk so each stays
        // under the 500 kB warning and caches independently.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('@google/genai')) return 'vendor-genai'
          if (
            id.includes('onnxruntime-web') ||
            id.includes('@mintplex-labs/piper-tts-web')
          ) {
            return 'vendor-piper-wasm'
          }
          if (id.includes('maia3-js')) {
            return 'vendor-maia3'
          }
          if (
            /[\\/]node_modules[\\/](react-markdown|remark-|rehype-|micromark|mdast-|hast-|unist-|unified|vfile|property-information|space-separated-tokens|comma-separated-tokens|decode-named-character-reference|character-entities|html-url-attributes|devlop|bail|trough|zwitch|ccount|longest-streak|estree-util|style-to)/.test(
              id,
            )
          ) {
            return 'vendor-markdown'
          }
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) {
            return 'vendor-react'
          }
          if (/[\\/]node_modules[\\/](chess\.js|react-chessboard)[\\/]/.test(id)) {
            return 'vendor-chess'
          }
          return 'vendor'
        },
      },
    },
  },
  resolve: {
    alias: [
      // Keep both Piper WASM and Maia 3 on the single-threaded WASM-only ORT
      // bundle (`ort-wasm-simd-threaded.wasm`) so they share the cached binary
      // and never mismatch against the heavier JSEP/WebGPU WASM binary.
      { find: /^onnxruntime-web$/, replacement: 'onnxruntime-web/wasm' },
      { find: '@', replacement: path.resolve(__dirname, 'src') },
      { find: '@hooks', replacement: path.resolve(__dirname, 'src/hooks') },
      { find: '@lib', replacement: path.resolve(__dirname, 'src/lib') },
      { find: '@context', replacement: path.resolve(__dirname, 'src/lib/context') },
      { find: '@pages', replacement: path.resolve(__dirname, 'src/pages') },
      { find: '@constants', replacement: path.resolve(__dirname, 'src/lib/constants') },
      { find: '@api', replacement: path.resolve(__dirname, 'src/services/api') },
      { find: '@query', replacement: path.resolve(__dirname, 'src/services/query') },
      { find: '@store', replacement: path.resolve(__dirname, 'src/services/store') },
      { find: '@public', replacement: path.resolve(__dirname, 'public/images') },
      { find: '@assets', replacement: path.resolve(__dirname, 'assets') },
    ],
  },
}))
