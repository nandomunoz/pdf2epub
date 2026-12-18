import { describe, expect, it } from 'vitest';
import { buildLines, columnGroups, linesToParas, splitRegions, type TextItemLite } from '../src/lib/layout';

const item = (str: string, x0: number, base: number, w = str.length * 5, h = 10): TextItemLite => ({ str, x0, x1: x0 + w, y0: base - h, y1: base, h, base });

describe('columnas', () => {
  it('separa dos columnas y las ordena según la dirección', () => {
    const items: TextItemLite[] = [];
    for (let i = 0; i < 12; i++) {
      items.push(item('izquierda ' + i, 50, 100 + i * 14, 200));
      items.push(item('derecha ' + i, 320, 100 + i * 14, 200));
    }
    const ltr = columnGroups(items, 600, false);
    expect(ltr.length).toBe(2);
    expect(ltr[0][0].str.startsWith('izquierda')).toBe(true);
    const rtl = columnGroups(items, 600, true);
    expect(rtl[0][0].str.startsWith('derecha')).toBe(true);
  });
  it('una columna no se parte', () => {
    const items = Array.from({ length: 20 }, (_, i) => item('una línea larga de texto corrido número ' + i, 50, 100 + i * 14, 480));
    expect(columnGroups(items, 600, false).length).toBe(1);
  });
});

describe('párrafos', () => {
  it('une líneas y corta en huecos grandes', () => {
    const items = [
      item('Primera línea del párrafo que sigue', 50, 100, 450),
      item('en la línea siguiente sin cortar.', 50, 114, 300),
      item('Segundo párrafo después de un hueco', 50, 150, 450),
      item('que también continúa.', 50, 164, 200),
    ];
    const paras = linesToParas(buildLines(items));
    expect(paras.map((p) => p.text)).toEqual([
      'Primera línea del párrafo que sigue en la línea siguiente sin cortar.',
      'Segundo párrafo después de un hueco que también continúa.',
    ]);
  });
  it('ordena de derecha a izquierda las líneas árabes', () => {
    const lines = buildLines([item('السلام', 300, 100, 60), item('عليكم', 200, 100, 60)]);
    expect(lines[0].dir).toBe('rtl');
    expect(lines[0].text).toBe('السلام عليكم');
  });
});

describe('tablas', () => {
  it('detecta la tabla aunque los huecos estén rellenos de espacios', () => {
    const row = (y: number, a: string, b: string, c: string) => [item(a, 60, y, 30), item(' ', 90, y, 30), item(b, 120, y, 25), item(' ', 145, y, 38), item(c, 183, y, 16)];
    const lines = buildLines([...row(80, 'A', 'B', 'C'), ...row(108, '1450', '200', '30'), ...row(137, '1500', '900', '45')]);
    expect(lines[1].text).toBe('1450 200 30');
    expect(splitRegions(lines).regions.length).toBe(1);
  });

  it('saca como región tres filas seguidas con varias celdas', () => {
    const rows = [0, 1, 2].map((r) => [item('A' + r, 50, 100 + r * 14, 20), item('B' + r, 200, 100 + r * 14, 20), item('C' + r, 350, 100 + r * 14, 20)]).flat();
    const { text, regions } = splitRegions(buildLines([...rows, item('Texto normal debajo de la tabla', 50, 160, 300)]));
    expect(regions.length).toBe(1);
    expect(text.map((l) => l.text)).toEqual(['Texto normal debajo de la tabla']);
  });
});
