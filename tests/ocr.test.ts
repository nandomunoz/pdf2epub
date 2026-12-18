import { describe, expect, it } from 'vitest';
import { mergeReads, parseRead, type RawRead } from '../src/lib/ocr';

const word = (text: string, confidence: number, x0: number, y0: number, h = 30) => ({ text, confidence, bbox: { x0, x1: x0 + 80, y0, y1: y0 + h } });
const line = (text: string, confidence: number, y0: number, x0 = 100) => ({
  text, confidence, bbox: { x0, x1: x0 + 800, y0, y1: y0 + 30 },
  words: text.split(' ').map((t, i) => word(t, confidence, x0 + i * 90, y0)),
});
const read = (lines: any[], W = 1000, H = 1400): RawRead => ({ W, H, data: { blocks: [{ paragraphs: [{ bbox: { x0: 100, x1: 900, y0: 300, y1: 600 }, lines }] }] } });

describe('juntar lecturas', () => {
  it('cambia cada línea por la de más confianza, aunque la otra lectura tenga otro tamaño', () => {
    const a = read([line('linea uno mal', 50, 300), line('linea dos bien', 95, 340)]);
    const b = read([line('linea uno bien', 90, 600), line('linea dos peor', 60, 680)], 2000, 2800);
    const m = mergeReads([a, b]);
    const text = parseRead(m).paras.map((p) => p.text).join(' ');
    expect(text).toContain('linea uno bien');
    expect(text).toContain('linea dos bien');
    expect(m.H).toBe(1400);
  });
  it('quita una línea casi ilegible en el borde y las marcas de agua', () => {
    const r = read([line('adorno raro', 20, 60), line('texto del libro aqui', 92, 300), line('www.noor-book.com', 90, 340)]);
    const text = parseRead(r).paras.map((p) => p.text).join(' ');
    expect(text).toBe('texto del libro aqui');
  });
});
