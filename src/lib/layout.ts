import type { Dir, Para } from './types';
import { dirOf, endsSentence, joinLines, looksLikeFormula, marginKey, normalizeArabic } from './text';

/** Caja en coordenadas de página (origen arriba a la izquierda, unidades de PDF). */
export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface TextItemLite extends Box {
  str: string;
  /** Altura de la letra */
  h: number;
  /** Línea base (y) */
  base: number;
}

export interface Line extends Box {
  text: string;
  h: number;
  dir: Dir;
  /** Trozos separados por huecos grandes (indica tabla). */
  segments: number;
}

export interface ParaDraft extends Box {
  text: string;
  dir: Dir;
  h: number;
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** Busca un canal vertical vacío que separe dos columnas. Devuelve su x o null. */
export function findGutter(boxes: Box[], pageW: number, minBoxes = 8): number | null {
  const narrow = boxes.filter((b) => b.x1 - b.x0 < pageW * 0.45);
  if (narrow.length < minBoxes) return null;
  const N = 100;
  const cov = new Array<number>(N).fill(0);
  for (const b of narrow) {
    const a = Math.max(0, Math.floor((b.x0 / pageW) * N));
    const z = Math.min(N - 1, Math.floor((b.x1 / pageW) * N));
    for (let i = a; i <= z; i++) cov[i]++;
  }
  const thr = Math.floor(narrow.length * 0.01);
  let best: [number, number] | null = null;
  let start = -1;
  for (let i = 30; i <= 71; i++) {
    const empty = i <= 70 && cov[i] <= thr;
    if (empty && start < 0) start = i;
    if (!empty && start >= 0) {
      if (!best || i - start > best[1] - best[0]) best = [start, i];
      start = -1;
    }
  }
  if (!best) return null;
  const gx = ((best[0] + best[1]) / 2 / N) * pageW;
  const left = narrow.filter((b) => (b.x0 + b.x1) / 2 < gx);
  const right = narrow.filter((b) => (b.x0 + b.x1) / 2 >= gx);
  if (left.length < narrow.length * 0.2 || right.length < narrow.length * 0.2) return null;
  // Las dos columnas deben ocupar buena parte de la altura de la otra
  const span = (bs: Box[]) => Math.max(...bs.map((b) => b.y1)) - Math.min(...bs.map((b) => b.y0));
  if (span(left) < span(right) * 0.3 || span(right) < span(left) * 0.3) return null;
  return gx;
}

/**
 * Agrupa cajas en orden de lectura: lo que cruza el canal por arriba, las
 * columnas (de derecha a izquierda si el texto es árabe) y lo que cruza por abajo.
 */
export function columnGroups<T extends Box>(boxes: T[], pageW: number, rtl: boolean, minBoxes = 8): T[][] {
  const gx = findGutter(boxes, pageW, minBoxes);
  if (gx == null) return [boxes];
  const left: T[] = [];
  const right: T[] = [];
  const span: T[] = [];
  for (const b of boxes) {
    if (b.x0 < gx - 2 && b.x1 > gx + 2) span.push(b);
    else ((b.x0 + b.x1) / 2 < gx ? left : right).push(b);
  }
  const colTop = Math.min(...[...left, ...right].map((b) => b.y0));
  const top = span.filter((b) => b.y0 <= colTop);
  const bottom = span.filter((b) => b.y0 > colTop);
  const cols = rtl ? [right, left] : [left, right];
  return [top, ...cols, bottom].filter((g) => g.length > 0);
}

/** Agrupa fragmentos de texto en líneas por su línea base. */
export function buildLines(items: TextItemLite[]): Line[] {
  // Los fragmentos que son solo espacios rellenan huecos (p. ej. entre celdas): se ignoran y el espacio se repone por distancia
  const sorted = [...items].filter((i) => i.str.trim().length > 0).sort((a, b) => a.base - b.base || a.x0 - b.x0);
  const rows: TextItemLite[][] = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    if (row) {
      const ref = row[0];
      if (Math.abs(it.base - ref.base) < Math.min(it.h, ref.h) * 0.5) {
        row.push(it);
        continue;
      }
    }
    rows.push([it]);
  }
  return rows.map((row) => {
    const raw = row.map((r) => r.str).join('');
    const dir = dirOf(raw);
    const ordered = [...row].sort((a, b) => (dir === 'rtl' ? b.x1 - a.x1 : a.x0 - b.x0));
    const h = median(row.map((r) => r.h));
    let text = '';
    let segments = 1;
    for (let i = 0; i < ordered.length; i++) {
      const it = ordered[i];
      if (i > 0) {
        const prev = ordered[i - 1];
        const gap = dir === 'rtl' ? prev.x0 - it.x1 : it.x0 - prev.x1;
        if (gap > h * 2) segments++;
        if (gap > h * 0.15 && !/\s$/u.test(text) && !/^\s/u.test(it.str)) text += ' ';
      }
      text += it.str;
    }
    return {
      text: normalizeArabic(text).replace(/\s+/gu, ' ').trim(),
      dir,
      h,
      segments,
      x0: Math.min(...row.map((r) => r.x0)),
      x1: Math.max(...row.map((r) => r.x1)),
      y0: Math.min(...row.map((r) => r.y0)),
      y1: Math.max(...row.map((r) => r.y1)),
    };
  }).filter((l) => l.text.length > 0);
}

/**
 * Separa tablas (3 o más líneas seguidas con 3 o más trozos) y fórmulas.
 * Devuelve las líneas que siguen siendo texto y las regiones a recortar como imagen.
 */
export function splitRegions(lines: Line[]): { text: Line[]; regions: Box[] } {
  const isTableRow = lines.map((l) => l.segments >= 3);
  const isFormula = lines.map((l) => looksLikeFormula(l.text));
  const mark = new Array<boolean>(lines.length).fill(false);
  for (let i = 0; i < lines.length; ) {
    if (!isTableRow[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < lines.length && isTableRow[j]) j++;
    if (j - i >= 3) for (let k = i; k < j; k++) mark[k] = true;
    i = j;
  }
  for (let i = 0; i < lines.length; i++) if (isFormula[i]) mark[i] = true;
  const text: Line[] = [];
  const regions: Box[] = [];
  let cur: Box | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (mark[i]) {
      if (cur) {
        cur.x0 = Math.min(cur.x0, l.x0);
        cur.x1 = Math.max(cur.x1, l.x1);
        cur.y1 = Math.max(cur.y1, l.y1);
      } else cur = { x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1 };
    } else {
      if (cur) regions.push(cur);
      cur = null;
      text.push(l);
    }
  }
  if (cur) regions.push(cur);
  return { text, regions };
}

/** Une líneas en párrafos por huecos, sangrías, cambios de tamaño y líneas cortas. */
export function linesToParas(lines: Line[]): ParaDraft[] {
  if (!lines.length) return [];
  const colX0 = Math.min(...lines.map((l) => l.x0));
  const colX1 = Math.max(...lines.map((l) => l.x1));
  const colW = colX1 - colX0 || 1;
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const g = lines[i].y0 - lines[i - 1].y1;
    if (g >= 0 && g < lines[i].h * 3) gaps.push(g);
  }
  const medGap = gaps.length ? median(gaps) : lines[0].h * 0.3;
  const out: ParaDraft[] = [];
  let cur: ParaDraft | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const prev = lines[i - 1];
    let brk = !cur;
    if (cur && prev) {
      const gap = l.y0 - prev.y1;
      const sizeChange = Math.abs(l.h - prev.h) > prev.h * 0.2;
      const bigGap = gap > Math.max(medGap * 1.8, medGap + l.h * 0.4);
      const indent = l.dir === 'rtl' ? colX1 - l.x1 > l.h * 1.2 : l.x0 - colX0 > l.h * 1.2;
      const prevIndent = prev.dir === 'rtl' ? colX1 - prev.x1 > prev.h * 1.2 : prev.x0 - colX0 > prev.h * 1.2;
      const prevShort = prev.dir === 'rtl' ? prev.x0 - colX0 > colW * 0.15 : colX1 - prev.x1 > colW * 0.15;
      brk = bigGap || sizeChange || (indent && !prevIndent) || (prevShort && endsSentence(prev.text)) || l.dir !== prev.dir;
    }
    if (brk || !cur) {
      cur = { text: l.text, dir: l.dir, h: l.h, x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1 };
      out.push(cur);
    } else {
      cur.text = joinLines(cur.text, l.text);
      cur.x0 = Math.min(cur.x0, l.x0);
      cur.x1 = Math.max(cur.x1, l.x1);
      cur.y1 = Math.max(cur.y1, l.y1);
    }
  }
  return out;
}

/** Convierte un borrador en párrafo de página, con su clave de margen si está arriba o abajo del todo. */
export function toPara(d: ParaDraft, pageH: number): Para {
  const y = d.y0 / pageH;
  const yEnd = d.y1 / pageH;
  const p: Para = { kind: 'p', text: d.text, dir: d.dir, y, size: d.h / pageH };
  if ((y < 0.09 || yEnd > 0.91) && d.text.length < 120) p.marginKey = marginKey(d.text);
  return p;
}
