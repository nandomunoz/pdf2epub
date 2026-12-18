import type { Dir, Lang } from './types';

// Rangos Unicode del árabe (letras, suplementos y formas de presentación)
const AR_PRESENTATION = /[\u{FB50}-\u{FDFF}\u{FE70}-\u{FEFE}]/gu;
const AR_ANY = /[\u{0600}-\u{06FF}\u{0750}-\u{077F}\u{08A0}-\u{08FF}\u{FB50}-\u{FDFF}\u{FE70}-\u{FEFC}]/u;
const AR_LETTER_G = /[\u{0621}-\u{064A}\u{0671}-\u{06D3}\u{FB50}-\u{FDFF}\u{FE70}-\u{FEFC}]/gu;
const LATIN_LETTER_G = /[A-Za-z\u{C0}-\u{24F}]/gu;
const BOM = /\u{FEFF}/gu;

/**
 * Normaliza texto árabe sin perder contenido: convierte formas de presentación
 * (ﻻ, ﺍ, …) en letras normales. Conserva diacríticos (tashkil) y tatweel.
 */
export function normalizeArabic(s: string): string {
  return s.replace(AR_PRESENTATION, (c) => c.normalize('NFKC')).replace(BOM, '');
}

export const countArabic = (s: string) => (s.match(AR_LETTER_G) || []).length;
export const countLatin = (s: string) => (s.match(LATIN_LETTER_G) || []).length;
export const hasArabic = (s: string) => AR_ANY.test(s);
export const dirOf = (s: string): Dir => (countArabic(s) > countLatin(s) ? 'rtl' : 'ltr');

const AR_WORD = /[\u{0621}-\u{064A}]{2,}/u;
const WORD_SPLIT = /[\s\u{200C}-\u{200F}.,\u{060C}\u{061B}:!\u{061F}?()«»"'\-]+/u;

/**
 * Detecta árabe extraído en orden visual (invertido). En orden lógico la ة y la ى
 * solo aparecen al final de palabra y el artículo ال al principio.
 */
export function arabicLooksReversed(s: string): boolean {
  const words = s.split(WORD_SPLIT).filter((w) => AR_WORD.test(w));
  if (words.length < 15) return false;
  let good = 0;
  let bad = 0;
  for (const w of words) {
    const first = w[0];
    const last = w[w.length - 1];
    if (last === 'ة' || last === 'ى') good++;
    if (first === 'ة' || first === 'ى') bad++;
    if (w.startsWith('ال') && w.length > 3) good++;
    if (w.endsWith('لا') && w.length > 3) bad++;
  }
  return bad > good && bad >= 5;
}

export type Reason = 'no-text' | 'unreadable' | 'ar-reversed' | 'gibberish' | 'forced';

export interface Quality {
  ok: boolean;
  reason?: Reason;
}

const BAD_CHARS = /[\u{FFFD}\u{E000}-\u{F8FF}\u{0}-\u{8}\u{E}-\u{1F}]/gu;
const LATIN_WORD = /[A-Za-z\u{C0}-\u{24F}]{4,}/gu;
const VOWEL = /[aeiouyáéíóúüàèìòùâêîôûäëïö]/iu;

/** Decide si el texto extraído de una página es aprovechable o hay que pasar a OCR. */
export function textQuality(raw: string): Quality {
  const s = normalizeArabic(raw);
  const chars = s.replace(/\s+/gu, '');
  if (chars.length < 25) return { ok: false, reason: 'no-text' };
  const bad = (chars.match(BAD_CHARS) || []).length;
  if (bad / chars.length > 0.03) return { ok: false, reason: 'unreadable' };
  if (arabicLooksReversed(s)) return { ok: false, reason: 'ar-reversed' };
  const latinWords = s.match(LATIN_WORD) || [];
  if (latinWords.length >= 15) {
    const noVowel = latinWords.filter((w) => !VOWEL.test(w)).length;
    if (noVowel / latinWords.length > 0.3) return { ok: false, reason: 'gibberish' };
  }
  return { ok: true };
}

const STOP_ES = new Set('de la que el en y los del se las por un para con no una su al lo como más pero sus le ya este esta también entre cuando muy sin sobre porque'.split(' '));
const STOP_EN = new Set('the of and to in is that it for was on are as with his they at be this have from by not but had what which their were you all'.split(' '));

/** Idiomas presentes en un texto, el principal primero. */
export function detectLangs(text: string): Lang[] {
  const ar = countArabic(text);
  const la = countLatin(text);
  const total = ar + la;
  if (total < 20) return [];
  let es = 0;
  let en = 0;
  const latinWords = text.toLowerCase().split(/[^a-záéíóúñü]+/u).filter(Boolean);
  for (const w of latinWords) {
    if (STOP_ES.has(w)) es++;
    if (STOP_EN.has(w)) en++;
  }
  // Frases de verdad y no ruido del OCR: en un texto real ~40 % de las palabras son de las más comunes
  const realLatin = la / total > 0.08 && es + en >= 3 && (es + en) / latinWords.length >= 0.2;
  es += (text.match(/[ñáéíóú¿¡]/giu) || []).length * 0.5;
  const latinLang = (): Lang => (en > es ? 'eng' : 'spa');
  const out: Lang[] = [];
  if (ar / total >= 0.5) {
    out.push('ara');
    if (la / total > 0.05 && realLatin) out.push(latinLang());
  } else {
    out.push(latinLang());
    if (ar / total > 0.05) out.push('ara');
  }
  return out;
}

const TERMINAL = /[.!?…:;»"”)\]\u{061F}\u{06D4}]\s*$/u;
export const endsSentence = (s: string) => TERMINAL.test(s);
const LOWER_START = /^[a-záéíóúñüàèìòùç]/u;
export const startsLower = (s: string) => LOWER_START.test(s);
const SOFT_HYPHEN_END = /\u{AD}$/u;
const HYPHEN_END = /[a-záéíóúñü]-$/iu;

/**
 * Une dos líneas de un mismo párrafo. Deshace el guion de fin de línea solo
 * cuando es claro: letra + guion y la línea siguiente empieza en minúscula.
 */
export function joinLines(a: string, b: string): string {
  const left = a.replace(/\s+$/u, '');
  const right = b.replace(/^\s+/u, '');
  if (!left) return right;
  if (!right) return left;
  if (SOFT_HYPHEN_END.test(left)) return left.slice(0, -1) + right;
  if (HYPHEN_END.test(left) && startsLower(right)) return left.slice(0, -1) + right;
  return left + ' ' + right;
}

const BIDI_MARKS = /[\u{200E}\u{200F}\u{202A}-\u{202E}\u{2066}-\u{2069}]/gu;
const TRAILING_JUNK = /([.!?…»"”\u{061F}])\s+[^\p{L}\p{N}\s]{1,2}$/u;
/** Limpia restos del OCR: marcas invisibles de dirección y signos sueltos tras el punto final (manchas). */
export function cleanOcr(s: string): string {
  return arabicPunct(s.replace(BIDI_MARKS, '').replace(TRAILING_JUNK, '$1').replace(/\s+/gu, ' ').trim());
}

const AR_PUNCT: Record<string, string> = { ',': '\u{060C}', ';': '\u{061B}', '?': '\u{061F}' };
/** Tesseract devuelve la coma, el punto y coma y la interrogación latinos: tras una letra árabe se cambian por los árabes. */
export function arabicPunct(s: string): string {
  let open = 0;
  // Tesseract también lee la coma árabe como "»": se cambia si no hay un "«" abierto
  const quotes = s.replace(/[«»]/gu, (c, i: number) => {
    if (c === '«') {
      open++;
      return c;
    }
    if (open > 0) {
      open--;
      return c;
    }
    return /[\u{0621}-\u{064A}\u{064B}-\u{0652}]/u.test(s[i - 1] ?? '') ? '\u{060C}' : c;
  });
  return quotes.replace(/(?<=[\u{0621}-\u{064A}\u{064B}-\u{0652}])[,;?]/gu, (c) => AR_PUNCT[c]);
}

const WATERMARKS = [/https?:\/\/\S+/iu, /www\.\S+/iu, /kotob\s*\.?\s*has\s*\.?\s*it/iu, /noor[\s-]*book/iu, /مكتبة\s+نور/u];
/** Línea corta con una marca de agua de las webs de libros escaneados (patrones tomados de arabic-pdf2ebook). */
export function isWatermark(line: string): boolean {
  const t = line.trim();
  return t.length <= 80 && WATERMARKS.some((re) => re.test(t));
}

/** Una "palabra" del OCR que es solo una mota: sin letras, muy corta, y leída con poca confianza o mucho más pequeña que la línea. */
export function isSpeck(word: string, confidence: number, size = 1): boolean {
  const w = word.replace(BIDI_MARKS, '').trim();
  return !w || (!/\p{L}/u.test(w) && [...w].length <= 2 && (confidence < 65 || size < 0.35));
}

const DIGITS = /[0-9\u{0660}-\u{0669}\u{06F0}-\u{06F9}]+/gu;
/** Clave para reconocer cabeceras y pies repetidos: los números no cuentan. */
export function marginKey(s: string): string {
  return s.toLowerCase().replace(DIGITS, '#').replace(/\b[ivxlcdm]+\b/gu, '#').replace(/\s+/gu, ' ').trim();
}

const PAGE_NUMBER = /^[\s\-–—|.()[\]]*(?:[0-9\u{0660}-\u{0669}\u{06F0}-\u{06F9}]{1,4}|[ivxlcdm]{1,7})[\s\-–—|.()[\]]*$/iu;
export const isPageNumber = (s: string) => PAGE_NUMBER.test(s.trim());

const MATH = /[=+±×÷∑∏∫√∞≤≥≠≈∂∆∇πθλμσΩαβγδ^_→←⇒⇔∈∉⊂⊆∪∩]/gu;
const WORDISH = /[A-Za-z\u{C0}-\u{24F}\u{0621}-\u{064A}]{3,}/gu;
/** Línea con aspecto de fórmula. */
export function looksLikeFormula(s: string): boolean {
  const t = s.replace(/\s+/gu, '');
  if (t.length < 3) return false;
  const m = (t.match(MATH) || []).length;
  const letters = (t.match(WORDISH) || []).join('').length;
  return m >= 2 && m / t.length > 0.12 && letters / t.length < 0.6;
}

export const CHAPTER_RE =
  /^\s*(cap[ií]tulo|chapter|parte|part|libro|book|pr[oó]logo|prologue|ep[ií]logo|epilogue|introducci[oó]n|introduction|preface|prefacio|conclusi[oó]n|conclusion|الفصل|الباب|باب|فصل|المبحث|المقدمة|مقدمة|الخاتمة|خاتمة|تمهيد)(\s|$|[:.\-–—])/iu;
