import { createWorker, type Worker as TWorker } from 'tesseract.js';
import type { Lang, OcrSettings, Para } from './types';
import { columnGroups, toPara, type ParaDraft } from './layout';
import { cleanOcr, dirOf, isPageNumber, isSpeck, isWatermark, joinLines, normalizeArabic } from './text';

const url = (p: string) => new URL(import.meta.env.BASE_URL + p, location.href).href;

interface Pool {
  key: string;
  workers: TWorker[];
  free: TWorker[];
  waiters: ((w: TWorker) => void)[];
}
let pool: Pool | null = null;

export type LoadListener = (status: string, progress: number) => void;

/** Prepara N motores de Tesseract con los idiomas y el modo de página pedidos. */
export async function ensurePool(langs: Lang[], psm: OcrSettings['psm'], size: number, onLoad?: LoadListener) {
  const key = langs.join('+') + '|' + psm + '|' + size;
  if (pool?.key === key) return;
  await terminatePool();
  const workers: TWorker[] = [];
  for (let i = 0; i < size; i++) {
    const w = await createWorker(langs, 1, {
      workerPath: url('vendor/tesseract/worker.min.js'),
      corePath: url('vendor/tesseract/core'),
      workerBlobURL: false,
      logger: (m) => {
        if (onLoad && /load|initializ/u.test(m.status)) onLoad(m.status, m.progress);
      },
    });
    await w.setParameters({ tessedit_pageseg_mode: psm as any, user_defined_dpi: '300' });
    workers.push(w);
  }
  pool = { key, workers, free: [...workers], waiters: [] };
}

export async function terminatePool() {
  const p = pool;
  pool = null;
  if (p) await Promise.all(p.workers.map((w) => w.terminate().catch(() => undefined)));
}

function acquire(): Promise<TWorker> {
  if (!pool) throw new Error('El OCR no está preparado');
  const w = pool.free.pop();
  if (w) return Promise.resolve(w);
  return new Promise((res) => pool!.waiters.push(res));
}

function release(w: TWorker) {
  if (!pool || !pool.workers.includes(w)) return;
  const next = pool.waiters.shift();
  if (next) next(w);
  else pool.free.push(w);
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** Lectura en bruto de Tesseract, con el tamaño de la imagen leída. */
export interface RawRead {
  data: any;
  W: number;
  H: number;
}

/** Lee una página ya renderizada y devuelve la lectura en bruto. */
export async function recognizeRaw(canvas: HTMLCanvasElement): Promise<RawRead> {
  const w = await acquire();
  try {
    const { data } = await w.recognize(canvas, {}, { blocks: true, text: false });
    return { data, W: canvas.width, H: canvas.height };
  } finally {
    release(w);
  }
}

/** Reconoce el texto de una página ya renderizada y lo devuelve en párrafos ordenados. */
export async function recognize(canvas: HTMLCanvasElement): Promise<{ paras: Para[]; confidence: number; words: number }> {
  return parseRead(await recognizeRaw(canvas));
}

const scaleBox = (b: any, f: number) => ({ ...b, x0: b.x0 * f, x1: b.x1 * f, y0: b.y0 * f, y1: b.y1 * f });

/**
 * Junta varias lecturas de la misma página: cada línea de la primera se cambia por la misma línea
 * de otra lectura cuando esa la leyó con más confianza. Las lecturas pueden tener tamaños distintos.
 */
export function mergeReads(reads: RawRead[]): RawRead {
  const [base, ...others] = reads;
  if (!others.length) return base;
  const lines = (r: RawRead) => (r.data.blocks ?? []).flatMap((b: any) => (b.paragraphs ?? []).flatMap((p: any) => p.lines ?? []));
  const candidates = others.map((r) => ({ f: base.H / r.H, lines: lines(r) }));
  const data = structuredCloneish(base.data);
  for (const b of data.blocks ?? []) {
    for (const p of b.paragraphs ?? []) {
      p.lines = (p.lines ?? []).map((l: any) => {
        const yc = (l.bbox.y0 + l.bbox.y1) / 2;
        const h = Math.max(1, l.bbox.y1 - l.bbox.y0);
        let best = l;
        for (const c of candidates) {
          for (const m of c.lines) {
            const my = ((m.bbox.y0 + m.bbox.y1) / 2) * c.f;
            const overlapX = Math.min(l.bbox.x1, m.bbox.x1 * c.f) - Math.max(l.bbox.x0, m.bbox.x0 * c.f);
            if (Math.abs(my - yc) < h * 0.5 && overlapX > 0 && m.confidence > best.confidence + 2) {
              best = { ...m, bbox: scaleBox(m.bbox, c.f), words: (m.words ?? []).map((w: any) => ({ ...w, bbox: scaleBox(w.bbox, c.f) })) };
            }
          }
        }
        return best;
      });
    }
  }
  return { data, W: base.W, H: base.H };
}

/** Copia lo que usa parse (bloques, párrafos, líneas y palabras) sin arrastrar el resto. */
function structuredCloneish(data: any) {
  return {
    blocks: (data.blocks ?? []).map((b: any) => ({
      paragraphs: (b.paragraphs ?? []).map((p: any) => ({ bbox: p.bbox, lines: [...(p.lines ?? [])] })),
    })),
  };
}

/** Línea que no es texto del libro: una marca de agua, o una línea casi ilegible en el borde (adornos, manchas). */
function isJunkLine(text: string, confidence: number, yc: number, H: number): boolean {
  if (isWatermark(text)) return true;
  const edge = yc < H * 0.12 || yc > H * 0.9;
  return edge && confidence < 45;
}

export function parseRead({ data, W, H }: RawRead) {
  const drafts: ParaDraft[] = [];
  let confSum = 0;
  let confN = 0;
  let words = 0;
  for (const b of data.blocks ?? []) {
    for (const p of b.paragraphs ?? []) {
      // Tesseract a veces mete en un párrafo una línea lejana (el número de página): se corta por huecos grandes
      let cur: { text: string; hs: number[]; x0: number; x1: number; y0: number; y1: number; page: boolean } | null = null;
      const flush = () => {
        if (!cur) return;
        const text = cleanOcr(normalizeArabic(cur.text));
        if (text) drafts.push({ text, dir: dirOf(text), h: median(cur.hs), x0: cur.x0, x1: cur.x1, y0: cur.y0, y1: cur.y1 });
        cur = null;
      };
      for (const l of p.lines ?? []) {
        const ws = (l.words ?? []) as { text: string; confidence: number; bbox: { y0: number; y1: number } }[];
        for (const wd of ws) {
          const n = String(wd.text || '').length;
          confSum += wd.confidence * n;
          confN += n;
          words++;
        }
        // Fuera las motas pegadas a texto real; una línea que es solo un número (la página) se queda
        const real = ws.filter((wd) => /\p{L}/u.test(String(wd.text)));
        const lh = median(real.map((wd) => wd.bbox.y1 - wd.bbox.y0)) || 1;
        const kept = real.length ? ws.filter((wd) => !isSpeck(String(wd.text), wd.confidence, (wd.bbox.y1 - wd.bbox.y0) / lh)) : ws.filter((wd) => String(wd.text).trim());
        const lineText = kept.length ? kept.map((wd) => String(wd.text).trim()).join(' ') : ws.length ? '' : String(l.text || '').trim();
        if (!lineText) continue;
        if (isJunkLine(lineText, l.confidence ?? 100, (l.bbox.y0 + l.bbox.y1) / 2, H)) continue;
        const h = l.bbox.y1 - l.bbox.y0;
        const page = isPageNumber(lineText);
        if (cur && (page || cur.page || l.bbox.y0 - cur.y1 > 1.5 * Math.max(h, median(cur.hs)))) flush();
        if (!cur) cur = { text: '', hs: [], x0: l.bbox.x0, x1: l.bbox.x1, y0: l.bbox.y0, y1: l.bbox.y1, page };
        cur.text = joinLines(cur.text, lineText);
        cur.hs.push(h);
        cur.x0 = Math.min(cur.x0, l.bbox.x0);
        cur.x1 = Math.max(cur.x1, l.bbox.x1);
        cur.y1 = Math.max(cur.y1, l.bbox.y1);
      }
      flush();
    }
  }
  const rtl = drafts.filter((d) => d.dir === 'rtl').length > drafts.length / 2;
  const groups = columnGroups(drafts, W, rtl, 4).map((g) => [...g].sort((a, b) => a.y0 - b.y0));
  const paras = groups.flat().map((d) => toPara(d, H));
  return { paras, confidence: confN ? Math.round(confSum / confN) : 100, words };
}
