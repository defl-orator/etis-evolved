import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    {
      name: 'etis-app-spa-fallback',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          const url = req.url?.split('?')[0] ?? '';
          if (url === '/app' || (url.startsWith('/app/') && !url.includes('.'))) {
            req.url = '/app/index.html';
          }
          next();
        });
      },
    },
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['app-init.js', 'bear-logo.png', 'apple-touch-icon.png', 'pwa-icon-192.png', 'pwa-icon-512.png', 'icon.svg'],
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
            src: '/pwa-icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,svg,woff2}', 'bear-logo.png', 'apple-touch-icon.png', 'pwa-icon-*.png'],
        globIgnores: ['img/**', 'index.html', 'robots.txt', 'sitemap.xml', 'llms.txt', '.well-known/**'],
        navigateFallback: '/app/index.html',
        navigateFallbackDenylist: [
          /^\/$/,
          /^\/api\//,
          /^\/img\//,
          /^\/robots\.txt$/,
          /^\/sitemap\.xml$/,
          /^\/llms\.txt$/,
          /^\/\.well-known\//,
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        app: resolve(__dirname, 'app/index.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler') || id.includes('node_modules/@tanstack')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/@phosphor-icons')) {
            return 'vendor-icons';
          }
          return undefined;
        },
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
