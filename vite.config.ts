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
        name: 'CodeMind', short_name: 'CodeMind', description: 'Mind maps for code: code ⇄ map in 8 languages',
        lang: 'en', dir: 'ltr', start_url: './', scope: './', display: 'standalone', background_color: '#F5F6FA', theme_color: '#F5F6FA',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        orientation: 'any',
        categories: ['education', 'productivity', 'developer tools'],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}', 'grammars/tree-sitter.wasm', 'grammars/tree-sitter-{python,javascript,java,kotlin,c_sharp,cpp,html,css}.wasm'],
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
