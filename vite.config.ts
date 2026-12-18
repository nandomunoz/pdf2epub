import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { viteStaticCopy } from 'vite-plugin-static-copy';

// En GitHub Pages la web vive en /pdf2epub/
const base = process.env.BASE_PATH ?? '/pdf2epub/';

export default defineConfig({
  base,
  plugins: [
    react(),
    // Ficheros pesados que se sirven tal cual y se guardan en caché la primera vez que se usan
    viteStaticCopy({
      targets: [
        { src: 'node_modules/tesseract.js/dist/worker.min.js', dest: 'vendor/tesseract', rename: { stripBase: true } },
        { src: 'node_modules/tesseract.js-core/tesseract-core*.wasm.js', dest: 'vendor/tesseract/core', rename: { stripBase: true } },
        { src: 'node_modules/@techstark/opencv-js/dist/opencv.js', dest: 'vendor/opencv', rename: { stripBase: true } },
        { src: 'node_modules/pdfjs-dist/cmaps/*', dest: 'vendor/pdfjs/cmaps', rename: { stripBase: true } },
        { src: 'node_modules/pdfjs-dist/standard_fonts/*', dest: 'vendor/pdfjs/standard_fonts', rename: { stripBase: true } },
        { src: 'node_modules/pdfjs-dist/wasm/*', dest: 'vendor/pdfjs/wasm', rename: { stripBase: true } },
      ],
    }),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'PDF a EPUB',
        short_name: 'PDF a EPUB',
        description: 'Convierte PDF de texto o escaneados (español, inglés, árabe) a EPUB, sin que salgan de tu dispositivo.',
        lang: 'es',
        theme_color: '#0f2f6b',
        background_color: '#f4f7fc',
        display: 'standalone',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,webmanifest}'],
        globIgnores: ['vendor/**'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/vendor/'),
            handler: 'CacheFirst',
            options: { cacheName: 'vendor', expiration: { maxEntries: 400 } },
          },
          {
            urlPattern: ({ url }) => url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('tesseract.js-data'),
            handler: 'CacheFirst',
            options: { cacheName: 'tessdata', expiration: { maxEntries: 20 }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
    }),
  ],
  worker: { format: 'iife' },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
