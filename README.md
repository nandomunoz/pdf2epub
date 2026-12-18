# PDF a EPUB

**Convierte un PDF de texto o escaneado, en español, inglés o árabe, en un EPUB que se adapta a la pantalla. Todo pasa en tu navegador: el PDF no se sube a ningún sitio.**

Web: https://nandomunoz.com/pdf2epub/ (en [español](https://nandomunoz.com/pdf2epub/?lang=es), [English](https://nandomunoz.com/pdf2epub/?lang=en) y [العربية](https://nandomunoz.com/pdf2epub/?lang=ar)) · Se instala en Android desde el menú del navegador ("Añadir a pantalla de inicio") y funciona sin conexión.

- [Qué hace](#qué-hace)
- [Cómo se usa](#cómo-se-usa)
- [Cómo funciona por dentro](#cómo-funciona-por-dentro)
- [Desarrollo](#desarrollo)
- [Créditos y licencias](#créditos-y-licencias)

## Qué hace

- **Lee el texto del PDF** cuando lo tiene. Si una página no tiene texto, o el texto sale roto (fuentes sin mapa Unicode, árabe al revés, letras sin sentido), esa página se lee como imagen con OCR.
- **OCR local** con Tesseract (modelos `best_int`), sin ningún servicio en la nube. Cada escaneo se lee a unas 2 veces su resolución propia. Antes del OCR, OpenCV limpia la imagen: endereza, quita ruido, sube el contraste local (CLAHE), amplía la letra pequeña y binariza con Sauvola, un umbral pensado para papel viejo. Si una página sale dudosa, se lee otra vez en grises y se junta línea a línea con la primera lectura. Si aun así es ilegible, va al libro como imagen de la página en vez de texto basura. Se quitan las marcas de agua de las webs de libros escaneados y los adornos ilegibles de los bordes.
- **Árabe de verdad**: normaliza las formas de presentación sin tocar los diacríticos ni el tatweel, y el EPUB va de derecha a izquierda (`dir="rtl"` y `page-progression-direction="rtl"`).
- **No borra contenido**: las cabeceras y los números de página se conservan, pequeños y en gris. Une las líneas en párrafos, deshace los guiones de fin de línea cuando la palabra es clara y junta los párrafos partidos entre páginas.
- **Capítulos**: usa el índice del PDF si lo tiene; si no, busca los títulos (por tamaño de letra o por palabras como Capítulo, Chapter, الفصل o باب); si tampoco, parte el libro en bloques de 20 páginas.
- **Maquetación**: detecta dos columnas (de derecha a izquierda en árabe), conserva las imágenes de los PDF de texto y mete las tablas y las fórmulas como imagen para que no se desordenen.
- **Sigue donde lo dejaste**: cada página se guarda en el navegador (IndexedDB) al terminarla. Si cierras la página, abre el mismo PDF y seguirá desde ahí.
- **Revisión**: marca las páginas leídas con poca confianza. Puedes volver a leerlas con otros ajustes o corregir el texto a mano antes de descargar.
- **Web en tres idiomas**: español, inglés y árabe (de derecha a izquierda), con modo claro, oscuro y de contraste alto, y una sección de preguntas frecuentes con buscador. El idioma sale de `?lang=`, de la última elección o del navegador.
- **EPUB 3 válido** (lo comprueba EPUBCheck en cada cambio), con portada, índice, lista de páginas y `toc.ncx` para lectores antiguos.

## Cómo se usa

1. Abre la web y elige un PDF.
2. Revisa el título, el autor, los idiomas que se han detectado y la portada.
3. Pulsa **Convertir**. Las páginas con texto van muy rápido; las escaneadas tardan de 5 a 30 segundos cada una según el equipo.
4. Revisa las páginas dudosas, si las hay, y pulsa **Descargar EPUB**.

## Cómo funciona por dentro

| Paso | Archivo | Librerías |
|---|---|---|
| Abrir el PDF, texto con posiciones, índice, imágenes | `src/lib/pdf.ts` | pdf.js |
| Calidad del texto, árabe, idioma, guiones | `src/lib/text.ts` | — |
| Columnas, líneas, párrafos, tablas y fórmulas | `src/lib/layout.ts` | — |
| Limpieza de la imagen (en un worker) | `src/workers/preprocess.worker.ts` | OpenCV.js |
| OCR con varios workers | `src/lib/ocr.ts` | tesseract.js |
| Progreso guardado por página | `src/lib/db.ts` | idb |
| Cabeceras, títulos, párrafos entre páginas, capítulos | `src/lib/assemble.ts` | — |
| EPUB 3 | `src/lib/epub.ts` | JSZip |
| Interfaz | `src/App.tsx` | React y LUZ (tema oslo) |
| Textos de la web en es, en y ar | `src/i18n.ts` | — |
| Preguntas frecuentes | `src/faq.ts` | — |

Los archivos pesados (núcleos de Tesseract, OpenCV, mapas de pdf.js) se sirven desde `vendor/` y se guardan en caché la primera vez que se usan. Los modelos de cada idioma se descargan de jsDelivr la primera vez y quedan guardados, así que después funciona sin conexión.

## Desarrollo

Necesitas Node 22.

```sh
npm install
npm run dev          # servidor local en http://localhost:5173/pdf2epub/
npm test             # pruebas unitarias (Vitest)
npm run build        # web en dist/
npm run samples      # vuelve a generar los PDF de prueba de tests/fixtures
npm run e2e          # convierte los 6 PDF de prueba en Chromium y deja los EPUB en out/
npm run epubcheck    # valida los EPUB de out/ con EPUBCheck (necesita Java)
```

Con Chrome instalado y sin el Chromium de Playwright: `PW_CHANNEL=chrome npm run e2e`.

Cada push a `main` pasa las pruebas, convierte las muestras, valida los EPUB y publica la web en GitHub Pages (`.github/workflows/ci.yml`).

### LUZ y el tema oslo

La interfaz usa [LUZ](https://luzds.com) con el tema **oslo** en tono azul (`<html data-theme="oslo" data-tone="azul">`). El tema aún no está publicado en npm, así que `public/luz/` tiene una copia compilada desde la rama `feat/oslo-theme-and-components` de LUZ (el commit está en `public/luz/VERSION.txt`). Para actualizarla:

```sh
node scripts/vendor-luz.mjs ../luz
```

## Créditos y licencias

El código de este proyecto tiene licencia [MIT](LICENSE). Usa estas librerías, cada una con su licencia:

- [LUZ](https://luzds.com): MIT (`public/luz/LICENSE.txt`)
- [pdf.js](https://github.com/mozilla/pdf.js): Apache 2.0
- [tesseract.js](https://github.com/naptha/tesseract.js) y tesseract.js-core: Apache 2.0
- [OpenCV.js](https://github.com/TechStark/opencv-js): Apache 2.0
- [JSZip](https://github.com/Stuk/jszip): MIT o GPLv3 (se usa con MIT)
- [idb](https://github.com/jakearchibald/idb): ISC
- [React](https://react.dev): MIT
- [arabic-pdf2ebook](https://github.com/Blhota/arabic-pdf2ebook): Apache 2.0. La limpieza "libro" (CLAHE, Sauvola, medida de la altura de línea y ampliación Lanczos), el guardar como imagen las páginas ilegibles y los patrones de marcas de agua están adaptados de su código Python a TypeScript.

---

Los textos en inglés y árabe de la web y de las preguntas frecuentes los ha traducido una IA y aún no los ha revisado una persona.

Este README lo ha redactado una IA (Claude).
