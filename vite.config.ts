import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  plugins: [react(), VitePWA({
    registerType: 'prompt',
    includeAssets: ['fonts/Manrope-Variable.ttf', 'fonts/OFL.txt'],
    manifest: {
      name: 'PitchCut Creator Studio',
      short_name: 'PitchCut',
      description: 'Edit talking-head clips and build original reference-guided drafts.',
      theme_color: '#141613',
      background_color: '#141613',
      display: 'standalone',
      start_url: './',
      scope: './',
      icons: [{ src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
    },
    workbox: {
      globPatterns: ['**/*.{js,css,html,png,woff,woff2,ttf,txt}'],
      globIgnores: ['assets/pitchcut-cutout-v1*', 'assets/vision_wasm_*'],
      runtimeCaching: [{
        urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/assets\/(?:pitchcut-cutout-v1\.(?:js|tflite)|vision_wasm_(?:module_)?internal\.(?:js|wasm))$/.test(url.pathname),
        handler: 'CacheFirst',
        options: { cacheName: 'pitchcut-person-cutout-v1', cacheableResponse: { statuses: [200] } },
      }],
    },
  })],
  server: {
    port: 3000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
