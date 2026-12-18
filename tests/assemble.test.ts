import { describe, expect, it } from 'vitest';
import { assemble, toBlocks } from '../src/lib/assemble';
import type { PageResult, Para } from '../src/lib/types';

const p = (text: string, y: number, extra: Partial<Para> = {}): Para => ({ kind: 'p', text, dir: 'ltr', y, size: 0.015, ...extra });
const page = (n: number, paras: Para[]): PageResult => ({ bookId: 'b', page: n, source: 'text', confidence: 100, paras, images: [] });

function book(n: number): PageResult[] {
  return Array.from({ length: n }, (_, i) =>
    page(i + 1, [
      p('Historia de Roma', 0.03, { marginKey: 'historia de roma' }),
      p('Texto de la página ' + (i + 1) + ' que termina sin punto y', 0.2),
      p('sigue en minúscula.', 0.5),
      p(String(i + 1), 0.95, { marginKey: '#' }),
    ]),
  );
}

describe('toBlocks', () => {
  it('atenúa cabeceras y números sin borrarlos', () => {
    const blocks = toBlocks(book(5));
    const running = blocks.filter((b) => b.kind === 'running');
    expect(running.length).toBe(10);
  });
  it('une un párrafo partido entre páginas', () => {
    const pages = [page(1, [p('El viaje empezó al amanecer y', 0.5)]), page(2, [p('continuó toda la tarde.', 0.1)])];
    const blocks = toBlocks(pages).filter((b) => b.kind === 'p');
    expect(blocks.length).toBe(1);
    expect(blocks[0].kind === 'p' && blocks[0].text).toBe('El viaje empezó al amanecer y continuó toda la tarde.');
  });
  it('detecta títulos por tamaño y por palabra clave', () => {
    const pages = [
      page(1, [p('Capítulo 1', 0.1), p('Texto normal con bastante contenido para ser cuerpo del libro.', 0.3)]),
      page(2, [p('Un título grande', 0.1, { size: 0.03 }), p('Más texto normal con bastante contenido para ser cuerpo.', 0.3)]),
    ];
    const heads = toBlocks(pages).filter((b) => b.kind === 'h');
    expect(heads.length).toBe(2);
  });
});

describe('capítulos', () => {
  it('usa los marcadores del PDF', () => {
    const ch = assemble(book(6), [{ title: 'Uno', page: 1, depth: 0 }, { title: 'Dos', page: 4, depth: 0 }], 6);
    expect(ch.map((c) => c.title)).toEqual(['Uno', 'Dos']);
  });
  it('sin marcadores ni títulos, parte en bloques de páginas', () => {
    const ch = assemble(book(45), [], 45);
    expect(ch.map((c) => c.title)).toEqual(['Páginas 1–20', 'Páginas 21–40', 'Páginas 41–45']);
  });
  it('sin marcadores, usa los títulos de capítulo', () => {
    const pages = [1, 2, 3].map((n) => page(n, [p('Capítulo ' + n, 0.1), p('Contenido del capítulo con texto suficiente.', 0.3)]));
    expect(assemble(pages, [], 3).map((c) => c.title)).toEqual(['Capítulo 1', 'Capítulo 2', 'Capítulo 3']);
  });
});
