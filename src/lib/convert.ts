import type { BookMeta, ConvertSettings, Lang, OcrSettings, Para, PageImage, PageResult } from './types';
import { cropToBlob, extractItems, freeCanvas, imageBoxes, ocrScale, openPdf, readInfo, readOutline, renderPage, scanPpi, type PDFDocumentProxy, type PDFPageProxy } from './pdf';

/** Escala de OCR adaptada a la resolución del escaneo. */
async function scaleFor(page: PDFPageProxy): Promise<number> {
  return ocrScale(page, await scanPpi(page).catch(() => null));
}
import { buildLines, columnGroups, linesToParas, splitRegions, toPara, type Box } from './layout';
import { detectLangs, dirOf, textQuality, type Reason } from './text';
import { preprocess } from './preprocess';
import { ensurePool, recognize, terminatePool, type LoadListener, recognizeRaw, mergeReads, parseRead } from './ocr';
import * as db from './db';
import { assemble } from './assemble';
import { buildEpub, EPUB_LABELS, type EpubImage } from './epub';

export interface Analysis {
  file: File;
  pdf: PDFDocumentProxy;
  book: BookMeta;
  /** Páginas ya hechas de una conversión anterior */
  done: number;
  /** Muestra: páginas con texto aprovechable frente a las que necesitan OCR */
  sample: { text: number; ocr: number };
  detected: Lang[];
}

/** Huella del archivo: tamaño + primer y último MB. Sirve para reanudar. */
async function fingerprint(file: File): Promise<string> {
  const MB = 1 << 20;
  const head = await file.slice(0, MB).arrayBuffer();
  const tail = await file.slice(Math.max(0, file.size - MB)).arrayBuffer();
  const buf = new Uint8Array(head.byteLength + tail.byteLength + 16);
  buf.set(new Uint8Array(head), 0);
  buf.set(new Uint8Array(tail), head.byteLength);
  new DataView(buf.buffer).setFloat64(head.byteLength + tail.byteLength, file.size);
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function defaultWorkers(): number {
  const cores = navigator.hardwareConcurrency || 2;
  const mem = (navigator as any).deviceMemory ?? 8;
  const byMem = mem <= 2 ? 1 : mem <= 4 ? 2 : 4;
  return Math.max(1, Math.min(byMem, Math.floor(cores / 2) || 1));
}

function samplePages(n: number, k = 8): number[] {
  if (n <= k) return Array.from({ length: n }, (_, i) => i + 1);
  const out = new Set<number>();
  for (let i = 0; i < k; i++) out.add(1 + Math.round(((n - 1) * (i + 0.5)) / k));
  return [...out];
}

/** Abre el PDF, mira unas páginas y propone título, autor e idiomas. */
export type Status = 'open' | 'sample' | 'ocrLang';

export async function analyze(file: File, onStatus: (s: Status) => void): Promise<Analysis> {
  onStatus('open');
  const id = await fingerprint(file);
  const pdf = await openPdf(await file.arrayBuffer());
  const [info, outline, saved, done] = await Promise.all([readInfo(pdf), readOutline(pdf), db.getBook(id), db.donePages(id)]);
  onStatus('sample');
  let textPages = 0;
  let ocrPages = 0;
  let sampleText = '';
  const pages = samplePages(pdf.numPages);
  for (const p of pages) {
    const page = await pdf.getPage(p);
    const { items } = await extractItems(page);
    const raw = items.map((i) => i.str).join(' ');
    if (textQuality(raw).ok) {
      textPages++;
      sampleText += ' ' + raw;
    } else ocrPages++;
    page.cleanup();
  }
  let detected = detectLangs(sampleText);
  if (!detected.length) {
    onStatus('ocrLang');
    detected = await detectByOcr(pdf, pages[Math.floor(pages.length / 2)]).catch(() => []);
  }
  if (!detected.length) detected = ['spa'];
  const fileTitle = file.name.replace(/\.pdf$/iu, '').replace(/[_]+/gu, ' ');
  const settings: ConvertSettings = saved?.settings ?? {
    title: info.title || fileTitle,
    author: info.author,
    langs: detected,
    psm: '3',
    preprocess: 'auto',
    forceOcr: false,
    workers: defaultWorkers(),
  };
  const book: BookMeta = { id, fileName: file.name, numPages: pdf.numPages, outline, settings, updatedAt: Date.now() };
  return { file, pdf, book, done: done.size, sample: { text: textPages, ocr: ocrPages }, detected };
}

async function detectByOcr(pdf: PDFDocumentProxy, p: number): Promise<Lang[]> {
  await ensurePool(['ara', 'eng', 'spa'], '3', 1);
  const page = await pdf.getPage(p);
  const canvas = await renderPage(page, Math.min(2.5, await scaleFor(page)));
  try {
    const { paras } = await recognize(canvas);
    return detectLangs(paras.map((x) => x.text).join(' '));
  } finally {
    freeCanvas(canvas);
    page.cleanup();
    await terminatePool();
  }
}

export interface Progress {
  done: number;
  total: number;
  phase: 'text' | 'ocr-load' | 'ocr';
  ocrDone: number;
  ocrTotal: number;
  message?: string;
}

/** Intenta sacar la página del texto del PDF. Devuelve null y el motivo si hay que hacer OCR. */
async function textPage(pdf: PDFDocumentProxy, bookId: string, p: number, force: boolean): Promise<PageResult | { reason: Reason }> {
  const page = await pdf.getPage(p);
  try {
    const { items, W, H } = await extractItems(page);
    const raw = items.map((i) => i.str).join(' ');
    const q = textQuality(raw);
    if (force) return { reason: 'forced' };
    if (!q.ok) return { reason: q.reason ?? 'unreadable' };
    const rtl = dirOf(raw) === 'rtl';
    type Entry = { y0: number; para: Para } & Box;
    const groups = columnGroups(items, W, rtl);
    const regions: Box[] = [];
    const entries: Entry[][] = groups.map((g) => {
      const { text, regions: r } = splitRegions(buildLines(g));
      regions.push(...r);
      return linesToParas(text).map((d) => ({ ...d, para: toPara(d, H) }));
    });
    // Imágenes incrustadas + tablas y fórmulas, recortadas de la página renderizada
    const pics = (await imageBoxes(page).catch(() => [])).map((b) => ({ b, mime: 'image/jpeg' as const }));
    const crops = [...pics, ...regions.map((b) => ({ b, mime: 'image/png' as const }))];
    const images: PageImage[] = [];
    if (crops.length) {
      const scale = 2;
      const canvas = await renderPage(page, scale);
      let n = 0;
      for (const c of crops) {
        const blob = await cropToBlob(canvas, c.b, scale, c.mime);
        if (!blob) continue;
        const id = 'p' + p + '-' + ++n;
        images.push({ id, blob, mime: c.mime });
        const entry: Entry = { ...c.b, para: { kind: 'img', text: '', dir: rtl ? 'rtl' : 'ltr', y: c.b.y0 / H, imgId: id } };
        // Va a la columna que la contiene, o a la última
        const cx = (c.b.x0 + c.b.x1) / 2;
        const target = entries.find((g) => g.length && cx >= Math.min(...g.map((e) => e.x0)) && cx <= Math.max(...g.map((e) => e.x1))) ?? entries[entries.length - 1];
        if (target) target.push(entry);
        else entries.push([entry]);
      }
      freeCanvas(canvas);
    }
    const paras = entries.flatMap((g) => g.sort((a, b) => a.y0 - b.y0).map((e) => e.para));
    return { bookId, page: p, source: 'text', confidence: 100, paras, images };
  } finally {
    page.cleanup();
  }
}

/** Por debajo de esta confianza, el modo automático hace una segunda lectura y junta las dos, línea a línea. */
const AUTO_RETRY = 80;
/** Por debajo de esta confianza, la página se guarda como imagen: es mejor que texto ilegible (idea de arabic-pdf2ebook). */
const KEEP_AS_IMAGE = 40;

/** La página renderizada, reducida a una altura legible, como JPEG. */
function pageJpeg(canvas: HTMLCanvasElement, img: ImageData): Promise<Blob | null> {
  const maxH = 1400;
  const f = Math.min(1, maxH / img.height);
  const src = document.createElement('canvas');
  src.width = img.width;
  src.height = img.height;
  src.getContext('2d')!.putImageData(img, 0, 0);
  const out = document.createElement('canvas');
  out.width = Math.round(img.width * f);
  out.height = Math.round(img.height * f);
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, out.width, out.height);
  freeCanvas(src);
  return new Promise((res) => out.toBlob((b) => (freeCanvas(out), res(b)), 'image/jpeg', 0.75));
}

/** Renderiza, prepara y reconoce una página. */
export async function ocrPage(pdf: PDFDocumentProxy, bookId: string, p: number, s: OcrSettings): Promise<PageResult> {
  const page = await pdf.getPage(p);
  const canvas = await renderPage(page, await scaleFor(page));
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const original = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const read = async (mode: OcrSettings['preprocess']) => {
      const out = mode === 'none' ? original : await preprocess(original, mode);
      // La limpieza "libro" puede ampliar la imagen si la letra es pequeña
      canvas.width = out.width;
      canvas.height = out.height;
      ctx.putImageData(out, 0, 0);
      return recognizeRaw(canvas);
    };
    // Automática: limpieza "libro"; si la confianza sale baja, otra lectura en grises y se juntan línea a línea
    let raw = await read(s.preprocess === 'auto' ? 'book' : s.preprocess);
    let best = parseRead(raw);
    if (s.preprocess === 'auto' && best.confidence < AUTO_RETRY) {
      raw = mergeReads([raw, await read('gray')]);
      best = parseRead(raw);
    }
    const ocr = { langs: s.langs, psm: s.psm, preprocess: s.preprocess };
    if (best.confidence < KEEP_AS_IMAGE && best.words > 0) {
      const blob = await pageJpeg(canvas, original);
      if (blob) {
        const id = 'p' + p + '-scan';
        return {
          bookId, page: p, source: 'ocr', confidence: best.confidence, asImage: true, ocr,
          paras: [{ kind: 'img', text: '', dir: s.langs[0] === 'ara' ? 'rtl' : 'ltr', y: 0, imgId: id }],
          images: [{ id, blob, mime: 'image/jpeg' }],
        };
      }
    }
    const { paras, confidence } = best;
    return { bookId, page: p, source: 'ocr', confidence, paras, images: [], ocr };
  } finally {
    freeCanvas(canvas);
    page.cleanup();
  }
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>, signal: AbortSignal) {
  let i = 0;
  const run = async () => {
    while (i < items.length && !signal.aborted) {
      const t = items[i++];
      await fn(t);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, n) }, run));
}

/** Convierte todas las páginas que falten, guardando cada una al terminarla. */
export async function convert(a: Analysis, onProgress: (p: Progress) => void, signal: AbortSignal, onLoad?: LoadListener) {
  const { pdf, book } = a;
  const s = book.settings;
  await db.putBook(book);
  (navigator.storage as any)?.persist?.().catch(() => undefined);
  const done = await db.donePages(book.id);
  const total = book.numPages;
  const pending: { p: number; reason: Reason }[] = [];
  let count = done.size;
  const report = (phase: Progress['phase'], ocrDone = 0) => onProgress({ done: count, total, phase, ocrDone, ocrTotal: pending.length });
  report('text');
  for (let p = 1; p <= total && !signal.aborted; p++) {
    if (done.has(p)) continue;
    const r = await textPage(pdf, book.id, p, s.forceOcr);
    if ('reason' in r && !('page' in r)) pending.push({ p, reason: r.reason });
    else {
      await db.putPage(r as PageResult);
      count++;
      report('text');
    }
  }
  if (signal.aborted || !pending.length) return;
  report('ocr-load');
  await ensurePool(s.langs, s.psm, Math.min(s.workers, pending.length), onLoad);
  let ocrDone = 0;
  report('ocr', 0);
  await pool(pending, Math.min(s.workers, pending.length), async ({ p, reason }) => {
    const r = await ocrPage(pdf, book.id, p, s);
    r.reason = reason;
    await db.putPage(r);
    count++;
    ocrDone++;
    report('ocr', ocrDone);
  }, signal);
}

/** Vuelve a hacer el OCR de una página con otros ajustes. */
export async function reprocess(a: Analysis, p: number, s: OcrSettings): Promise<PageResult> {
  await ensurePool(s.langs, s.psm, 1);
  const old = await db.getPage(a.book.id, p);
  const r = await ocrPage(a.pdf, a.book.id, p, s);
  r.reason = old?.reason;
  await db.putPage(r);
  return r;
}

/** Guarda el texto corregido a mano: un párrafo por cada bloque separado por una línea en blanco. */
export async function saveEdited(page: PageResult, text: string): Promise<PageResult> {
  const blocks = text.split(/\n\s*\n/u).map((t) => t.replace(/\s*\n\s*/gu, ' ').trim()).filter(Boolean);
  // Si la página iba como imagen y ahora tiene texto escrito a mano, el texto la sustituye
  const keepScan = !(page.asImage && blocks.length);
  const imgs = page.paras.filter((p) => p.kind === 'img' && keepScan);
  const paras: Para[] = blocks.map((t, i) => ({ kind: 'p', text: t, dir: dirOf(t), y: (i + 0.5) / (blocks.length + 1) }));
  const r: PageResult = { ...page, paras: [...paras, ...imgs], images: keepScan ? page.images : [], asImage: page.asImage && !blocks.length, edited: true, confidence: 100 };
  await db.putPage(r);
  return r;
}

export const pageText = (r: PageResult) => r.paras.filter((p) => p.kind !== 'img').map((p) => p.text).join('\n\n');

export async function previewImage(a: Analysis, p: number): Promise<string> {
  const page = await a.pdf.getPage(p);
  const canvas = await renderPage(page, 1.5);
  const url = await new Promise<string>((res) => canvas.toBlob((b) => res(URL.createObjectURL(b!)), 'image/jpeg', 0.8));
  freeCanvas(canvas);
  page.cleanup();
  return url;
}

async function coverFromFirstPage(a: Analysis): Promise<EpubImage | undefined> {
  const page = await a.pdf.getPage(1);
  const vp = page.getViewport({ scale: 1 });
  const canvas = await renderPage(page, Math.min(3, 1400 / vp.height));
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
  freeCanvas(canvas);
  page.cleanup();
  return blob ? { data: blob, mime: 'image/jpeg' } : undefined;
}

export type CoverChoice = { kind: 'first' } | { kind: 'none' } | { kind: 'file'; file: File };

/** Monta el EPUB con lo guardado. */
export async function makeEpub(a: Analysis, cover: CoverChoice): Promise<Blob> {
  const pages = await db.getPages(a.book.id);
  const L = EPUB_LABELS[a.book.settings.langs[0] ?? 'spa'];
  const chapters = assemble(pages, a.book.outline, a.book.numPages, { pages: L.pages, start: L.start });
  const images = new Map<string, EpubImage>();
  for (const pg of pages) for (const im of pg.images) images.set(im.id, { data: im.blob, mime: im.mime });
  const coverImg =
    cover.kind === 'first' ? await coverFromFirstPage(a) : cover.kind === 'file' ? { data: cover.file, mime: cover.file.type || 'image/jpeg' } : undefined;
  const s = a.book.settings;
  const bytes = await buildEpub({ id: a.book.id, title: s.title, author: s.author, langs: s.langs, chapters, images, cover: coverImg });
  return new Blob([bytes as BlobPart], { type: 'application/epub+zip' });
}

export { terminatePool };
