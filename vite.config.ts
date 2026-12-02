import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null, // registered manually, optional for the user
      manifest: {
        name: 'CodeMind AI', short_name: 'CodeMind', description: 'Code ⇄ mind maps, visually and intelligently',
        lang: 'ar', dir: 'rtl', start_url: './', scope: './', display: 'standalone', background_color: '#141B2D', theme_color: '#141B2D',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}', 'grammars/tree-sitter.wasm', 'grammars/tree-sitter-{python,javascript,typescript}.wasm'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: 'index.html',
        runtimeCaching: [
          { urlPattern: /\/grammars\/.*\.wasm$/, handler: 'CacheFirst', options: { cacheName: 'grammars', expiration: { maxEntries: 40 } } },
          { urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/pyodide\//, handler: 'CacheFirst', options: { cacheName: 'pyodide', expiration: { maxEntries: 60 } } },
        ],
      },
    }),
  ],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  optimizeDeps: { exclude: ['web-tree-sitter'] },
  server: { port: 5173 },
});
