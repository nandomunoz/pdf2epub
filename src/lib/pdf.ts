import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Box, TextItemLite } from './layout';
import type { OutlineEntry } from './types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const vendor = (p: string) => new URL(import.meta.env.BASE_URL + 'vendor/' + p, location.href).href;

export type { PDFDocumentProxy, PDFPageProxy };

export async function openPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  return pdfjs.getDocument({
    data: new Uint8Array(data),
    cMapUrl: vendor('pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: vendor('pdfjs/standard_fonts/'),
    wasmUrl: vendor('pdfjs/wasm/'),
  }).promise;
}

const cleanTitle = (s: unknown) =>
  typeof s === 'string' ? s.replace(/^Microsoft (Word|PowerPoint) - /iu, '').replace(/\.(docx?|pdf|odt)$/iu, '').trim() : '';

export async function readInfo(pdf: PDFDocumentProxy): Promise<{ title: string; author: string }> {
  try {
    const { info } = (await pdf.getMetadata()) as { info: Record<string, unknown> };
    return { title: cleanTitle(info?.Title), author: typeof info?.Author === 'string' ? info.Author.trim() : '' };
  } catch {
    return { title: '', author: '' };
  }
}

/** Marcadores del PDF, aplanados con su profundidad y su página (empieza en 1). */
export async function readOutline(pdf: PDFDocumentProxy): Promise<OutlineEntry[]> {
  const out: OutlineEntry[] = [];
  const outline = await pdf.getOutline().catch(() => null);
  if (!outline) return out;
  const walk = async (nodes: any[], depth: number) => {
    for (const n of nodes) {
      try {
        let dest = n.dest;
        if (typeof dest === 'string') dest = await pdf.getDestination(dest);
        if (Array.isArray(dest) && dest[0] != null) {
          const ref = dest[0];
          const idx = typeof ref === 'number' ? ref : await pdf.getPageIndex(ref);
          const title = String(n.title || '').trim();
          if (title) out.push({ title, page: idx + 1, depth });
        }
      } catch {
        /* marcador roto: se ignora */
      }
      if (n.items?.length && depth < 3) await walk(n.items, depth + 1);
    }
  };
  await walk(outline, 0);
  return out;
}

/** Fragmentos de texto de la página con su caja, en coordenadas de página (escala 1). */
export async function extractItems(page: PDFPageProxy): Promise<{ items: TextItemLite[]; W: number; H: number }> {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items: TextItemLite[] = [];
  for (const it of tc.items as any[]) {
    if (typeof it.str !== 'string' || it.str.length === 0) continue;
    const t = pdfjs.Util.transform(vp.transform, it.transform);
    const h = Math.hypot(t[2], t[3]) || Math.abs(it.height) || 1;
    if (Math.abs(t[1]) > Math.abs(t[0]) * 2) continue; // texto vertical o girado: se omite
    const x = t[4];
    const base = t[5];
    const w = Math.abs(it.width) * vp.scale;
    items.push({ str: it.str, x0: x, x1: x + w, y0: base - h, y1: base, h, base });
  }
  return { items, W: vp.width, H: vp.height };
}

/** Cajas de las imágenes pintadas en la página, siguiendo la matriz de transformación. */
export async function imageBoxes(page: PDFPageProxy): Promise<Box[]> {
  const vp = page.getViewport({ scale: 1 });
  const ops = await page.getOperatorList();
  const O = pdfjs.OPS as Record<string, number>;
  const paint = new Set([O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject, O.paintImageXObjectRepeat].filter((v) => v != null));
  let ctm: number[] = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];
  const boxes: Box[] = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i] as any;
    if (fn === O.save) stack.push(ctm);
    else if (fn === O.restore) ctm = stack.pop() ?? ctm;
    else if (fn === O.transform) ctm = pdfjs.Util.transform(ctm, Array.from(args as ArrayLike<number>)) as number[];
    else if (fn === O.paintFormXObjectBegin) {
      stack.push(ctm);
      const m = args?.[0];
      if (m && m.length === 6) ctm = pdfjs.Util.transform(ctm, Array.from(m as ArrayLike<number>)) as number[];
    } else if (fn === O.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (paint.has(fn)) {
      const m = pdfjs.Util.transform(vp.transform, ctm);
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const b = {
        x0: Math.max(0, Math.min(...xs)),
        x1: Math.min(vp.width, Math.max(...xs)),
        y0: Math.max(0, Math.min(...ys)),
        y1: Math.min(vp.height, Math.max(...ys)),
      };
      const area = (b.x1 - b.x0) * (b.y1 - b.y0);
      const pageArea = vp.width * vp.height;
      // Ni iconos diminutos ni el fondo de una página escaneada
      if (b.x1 - b.x0 > 40 && b.y1 - b.y0 > 40 && area < pageArea * 0.7) boxes.push(b);
    }
  }
  // Quita duplicadas (máscara + imagen en el mismo sitio)
  return boxes.filter((b, i) => boxes.findIndex((c) => Math.abs(c.x0 - b.x0) < 2 && Math.abs(c.y0 - b.y0) < 2 && Math.abs(c.x1 - b.x1) < 2) === i);
}

export async function renderPage(page: PDFPageProxy, scale: number): Promise<HTMLCanvasElement> {
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(vp.width);
  canvas.height = Math.ceil(vp.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport: vp, background: '#ffffff' }).promise;
  return canvas;
}

/**
 * Escala para OCR. Si la página es un escaneo, se lee a unas 2 veces su resolución propia (entre 150 y 300 ppp):
 * ampliar mucho un escaneo pobre agranda el ruido y Tesseract lee peor. Si no, 300 ppp.
 * Siempre con un tope de píxeles según la memoria del equipo.
 */
export function ocrScale(page: PDFPageProxy, scanPpi?: number | null): number {
  const vp = page.getViewport({ scale: 1 });
  const mem = (navigator as any).deviceMemory ?? 8;
  const maxPx = mem <= 4 ? 8e6 : 14e6;
  const dpi = scanPpi ? Math.min(300, Math.max(150, scanPpi * 2)) : 300;
  return Math.min(dpi / 72, Math.sqrt(maxPx / (vp.width * vp.height)));
}

/** Resolución propia (ppp) de la imagen que ocupa la mayor parte de la página, o null si la página no es un escaneo. */
export async function scanPpi(page: PDFPageProxy): Promise<number | null> {
  const vp = page.getViewport({ scale: 1 });
  const ops = await page.getOperatorList();
  const O = pdfjs.OPS as Record<string, number>;
  let ctm: number[] = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];
  let best: { area: number; ppi: number } | null = null;
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i] as any;
    if (fn === O.save) stack.push(ctm);
    else if (fn === O.restore) ctm = stack.pop() ?? ctm;
    else if (fn === O.transform) ctm = pdfjs.Util.transform(ctm, Array.from(args as ArrayLike<number>)) as number[];
    else if (fn === O.paintFormXObjectBegin) {
      stack.push(ctm);
      const m = args?.[0];
      if (m && m.length === 6) ctm = pdfjs.Util.transform(ctm, Array.from(m as ArrayLike<number>)) as number[];
    } else if (fn === O.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject) {
      const px = fn === O.paintImageXObject ? Number(args?.[1]) : Number(args?.[0]?.width);
      const w = Math.hypot(ctm[0], ctm[1]);
      const h = Math.hypot(ctm[2], ctm[3]);
      if (!px || !w) continue;
      const area = w * h;
      const ppi = px / (w / 72);
      if (!best || area > best.area) best = { area, ppi };
    }
  }
  return best && best.area >= vp.width * vp.height * 0.4 ? Math.round(best.ppi) : null;
}

export function cropToBlob(canvas: HTMLCanvasElement, b: Box, scale: number, mime: 'image/jpeg' | 'image/png'): Promise<Blob | null> {
  const pad = 4 * scale;
  const x = Math.max(0, Math.floor(b.x0 * scale - pad));
  const y = Math.max(0, Math.floor(b.y0 * scale - pad));
  const w = Math.min(canvas.width - x, Math.ceil((b.x1 - b.x0) * scale + 2 * pad));
  const h = Math.min(canvas.height - y, Math.ceil((b.y1 - b.y0) * scale + 2 * pad));
  if (w < 4 || h < 4) return Promise.resolve(null);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(canvas, x, y, w, h, 0, 0, w, h);
  return new Promise((res) => c.toBlob((bl) => res(bl), mime, 0.85));
}

export function freeCanvas(c: HTMLCanvasElement) {
  c.width = 0;
  c.height = 0;
}
