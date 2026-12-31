import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { viteStaticCopy } from 'vite-plugin-static-copy';

// En GitHub Pages la web vive en /pdf2epub/
const base = process.env.BASE_PATH ?? '/pdf2epub/';

// Política de seguridad de la web publicada: solo se ejecuta código propio, así ningún script ajeno puede leer los PDF.
// jsdelivr: los datos de idioma del OCR (tesseract.js), que se descargan la primera vez.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' blob: https://cdn.jsdelivr.net",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// Solo al compilar: el servidor de desarrollo de Vite necesita scripts en línea
const csp = (): Plugin => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
});

export default defineConfig({
  base,
  plugins: [
    react(),
    csp(),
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
