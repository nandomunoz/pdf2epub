import { createWorker, type Worker as TWorker } from 'tesseract.js';
import type { Lang, OcrSettings, Para } from './types';
import { columnGroups, toPara, type ParaDraft } from './layout';
import { cleanOcr, dirOf, joinLines, normalizeArabic } from './text';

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

/** Reconoce el texto de una página ya renderizada y lo devuelve en párrafos ordenados. */
export async function recognize(canvas: HTMLCanvasElement): Promise<{ paras: Para[]; confidence: number; words: number }> {
  const w = await acquire();
  try {
    const { data } = await w.recognize(canvas, {}, { blocks: true, text: false });
    return parse(data, canvas.width, canvas.height);
  } finally {
    release(w);
  }
}

function parse(data: any, W: number, H: number) {
  const drafts: ParaDraft[] = [];
  let confSum = 0;
  let confN = 0;
  let words = 0;
  for (const b of data.blocks ?? []) {
    for (const p of b.paragraphs ?? []) {
      let text = '';
      const hs: number[] = [];
      for (const l of p.lines ?? []) {
        text = joinLines(text, String(l.text || '').trim());
        hs.push(l.bbox.y1 - l.bbox.y0);
        for (const wd of l.words ?? []) {
          const n = String(wd.text || '').length;
          confSum += wd.confidence * n;
          confN += n;
          words++;
        }
      }
      text = cleanOcr(normalizeArabic(text));
      if (!text) continue;
      drafts.push({ text, dir: dirOf(text), h: median(hs), x0: p.bbox.x0, x1: p.bbox.x1, y0: p.bbox.y0, y1: p.bbox.y1 });
    }
  }
  const rtl = drafts.filter((d) => d.dir === 'rtl').length > drafts.length / 2;
  const groups = columnGroups(drafts, W, rtl, 4).map((g) => [...g].sort((a, b) => a.y0 - b.y0));
  const paras = groups.flat().map((d) => toPara(d, H));
  return { paras, confidence: confN ? Math.round(confSum / confN) : 100, words };
}
