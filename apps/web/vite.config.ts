import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['bear-logo.png', 'icon.svg'],
      manifest: {
        name: 'ЕТИС EVOLVED',
        short_name: 'ЕТИС EVOLVED',
        description: 'Неофициальный PWA-клиент ЕТИС ПГНИУ нового поколения',
        theme_color: '#F2F2F6',
        background_color: '#F2F2F6',
        display: 'standalone',
        scope: '/',
        start_url: '/app/',
        lang: 'ru',
        icons: [
          {
            src: '/bear-logo.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}', 'bear-logo.png'],
        globIgnores: ['img/**', 'index.html'],
        navigateFallback: '/app/index.html',
        navigateFallbackDenylist: [/^\/$/, /^\/api\//, /^\/img\//],
      },
    }),
  ],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        app: resolve(__dirname, 'app/index.html'),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8787',
        changeOrigin: true,
      },
    },
  },
});
