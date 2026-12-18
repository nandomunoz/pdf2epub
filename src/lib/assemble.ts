import type { Block, Chapter, OutlineEntry, PageResult, Para, TextBlock } from './types';
import { CHAPTER_RE, dirOf, endsSentence, isPageNumber, joinLines, startsLower } from './text';

/** Mediana ponderada por la longitud del texto. */
function weightedMedian(pairs: [number, number][]): number {
  if (!pairs.length) return 0;
  const s = [...pairs].sort((a, b) => a[0] - b[0]);
  const total = s.reduce((t, p) => t + p[1], 0);
  let acc = 0;
  for (const [v, w] of s) {
    acc += w;
    if (acc >= total / 2) return v;
  }
  return s[s.length - 1][0];
}

/** ¿Se puede pegar el párrafo que abre una página al que cerró la anterior? */
export function canMerge(a: string, b: string): boolean {
  if (endsSentence(a)) return false;
  if (/[a-záéíóúñü]-$/iu.test(a) && startsLower(b)) return true;
  if (dirOf(a) === 'rtl' && dirOf(b) === 'rtl') return true;
  return startsLower(b);
}

/** Decide qué es cabecera o pie (se conservan atenuados) y qué es título. */
export function classify(pages: PageResult[]): Para[][] {
  const keyPages = new Map<string, Set<number>>();
  for (const pg of pages)
    for (const p of pg.paras)
      if (p.kind === 'p' && p.marginKey) {
        if (!keyPages.has(p.marginKey)) keyPages.set(p.marginKey, new Set());
        keyPages.get(p.marginKey)!.add(pg.page);
      }
  const withText = pages.filter((p) => p.paras.length).length;
  const minRepeat = Math.max(3, Math.ceil(withText * 0.2));
  const sizes: [number, number][] = [];
  for (const pg of pages) for (const p of pg.paras) if (p.kind === 'p' && p.size && !p.marginKey) sizes.push([p.size, p.text.length]);
  const body = weightedMedian(sizes);
  return pages.map((pg) =>
    pg.paras.map((p) => {
      if (p.kind !== 'p') return p;
      if (p.marginKey && (isPageNumber(p.text) || (keyPages.get(p.marginKey)?.size ?? 0) >= minRepeat)) return { ...p, kind: 'running' as const };
      const short = p.text.length < 150;
      if (short && body && p.size && p.size >= body * 1.3 && !pg.edited) return { ...p, kind: 'h' as const };
      if (p.text.length < 100 && CHAPTER_RE.test(p.text)) return { ...p, kind: 'h' as const };
      return p;
    }),
  );
}

/** Convierte las páginas en una secuencia de bloques, uniendo párrafos partidos entre páginas. */
export function toBlocks(pages: PageResult[]): Block[] {
  const classified = classify(pages);
  const blocks: Block[] = [];
  let open = -1; // último párrafo al que aún se puede pegar texto
  pages.forEach((pg, i) => {
    blocks.push({ kind: 'pagebreak', page: pg.page });
    let first = true;
    for (const p of classified[i]) {
      if (p.kind === 'running') {
        blocks.push({ kind: 'running', text: p.text, dir: p.dir, page: pg.page });
      } else if (p.kind === 'img') {
        if (p.imgId) blocks.push({ kind: 'img', imgId: p.imgId, page: pg.page });
        open = -1;
        first = false;
      } else if (p.kind === 'h') {
        blocks.push({ kind: 'h', text: p.text, dir: p.dir, page: pg.page });
        open = -1;
        first = false;
      } else {
        const prev = open >= 0 ? blocks[open] : null;
        if (first && prev && prev.kind === 'p' && canMerge(prev.text, p.text)) {
          prev.text = joinLines(prev.text, p.text);
        } else {
          blocks.push({ kind: 'p', text: p.text, dir: p.dir, page: pg.page });
          open = blocks.length - 1;
        }
        first = false;
      }
    }
  });
  return blocks;
}

interface Split {
  at: number;
  title: string;
  depth: number;
}

/** Parte el libro en capítulos: marcadores del PDF, si no títulos detectados, si no bloques de páginas. */
export interface ChapterLabels {
  pages: (a: number, b: number) => string;
  start: string;
}

const ES_LABELS: ChapterLabels = { pages: (a, b) => 'Páginas ' + a + '–' + b, start: 'Inicio' };

export function toChapters(blocks: Block[], outline: OutlineEntry[], numPages: number, chunk = 20, labels: ChapterLabels = ES_LABELS): Chapter[] {
  const pageAt = new Map<number, number>();
  blocks.forEach((b, i) => {
    if (b.kind === 'pagebreak') pageAt.set(b.page, i);
  });
  let splits: Split[] = [];
  if (outline.length) {
    const seen = new Set<number>();
    for (const e of outline) {
      const at = pageAt.get(e.page);
      if (at == null || seen.has(at)) continue;
      seen.add(at);
      splits.push({ at, title: e.title, depth: e.depth });
    }
  }
  if (splits.length < 2) {
    const heads = blocks.map((b, i) => ({ b, i })).filter((x) => x.b.kind === 'h') as { b: TextBlock; i: number }[];
    const strong = heads.filter((h) => CHAPTER_RE.test(h.b.text));
    const pick = strong.length >= 2 ? strong : heads.length >= 2 && heads.length <= Math.max(3, numPages / 2) ? heads : [];
    // El capítulo empieza en el salto de página que precede al título, si el título abre la página
    splits = pick.map((h) => {
      let at = h.i;
      for (let k = h.i - 1; k >= 0 && blocks[k].kind !== 'p' && blocks[k].kind !== 'h' && blocks[k].kind !== 'img'; k--) {
        if (blocks[k].kind === 'pagebreak') {
          at = k;
          break;
        }
      }
      return { at, title: h.b.text.slice(0, 120), depth: 0 };
    });
  }
  if (splits.length < 2) {
    splits = [];
    for (let p = 1; p <= numPages; p += chunk) {
      const at = pageAt.get(p) ?? [...pageAt.entries()].find(([pg]) => pg >= p)?.[1];
      if (at == null) continue;
      if (splits.length && splits[splits.length - 1].at === at) continue;
      splits.push({ at, title: labels.pages(p, Math.min(numPages, p + chunk - 1)), depth: 0 });
    }
  }
  splits.sort((a, b) => a.at - b.at);
  const chapters: Chapter[] = [];
  const first = splits[0]?.at ?? blocks.length;
  const front = blocks.slice(0, first);
  if (front.some((b) => b.kind === 'p' || b.kind === 'h' || b.kind === 'img')) chapters.push({ title: labels.start, depth: 0, blocks: front });
  else if (splits.length) splits[0].at = 0;
  splits.forEach((s, i) => {
    const end = i + 1 < splits.length ? splits[i + 1].at : blocks.length;
    chapters.push({ title: s.title, depth: s.depth, blocks: blocks.slice(s.at, end) });
  });
  if (!chapters.length) chapters.push({ title: 'Libro', depth: 0, blocks });
  return chapters;
}

export function assemble(pages: PageResult[], outline: OutlineEntry[], numPages: number, labels?: ChapterLabels): Chapter[] {
  return toChapters(toBlocks([...pages].sort((a, b) => a.page - b.page)), outline, numPages, 20, labels);
}
