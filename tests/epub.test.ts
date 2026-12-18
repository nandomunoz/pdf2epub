import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { buildEpub } from '../src/lib/epub';
import type { Chapter } from '../src/lib/types';

const chapters: Chapter[] = [
  { title: 'Inicio', depth: 0, blocks: [{ kind: 'pagebreak', page: 1 }, { kind: 'p', text: 'Hola <mundo> & "amigos"', dir: 'ltr', page: 1 }] },
  { title: 'Sub', depth: 1, blocks: [{ kind: 'pagebreak', page: 2 }, { kind: 'running', text: 'Cabecera', dir: 'ltr', page: 2 }, { kind: 'img', imgId: 'x', page: 2 }] },
];

describe('buildEpub', () => {
  it('escribe un EPUB 3 con mimetype sin comprimir, índice y páginas', async () => {
    const bytes = await buildEpub({
      id: 'abcdef0123456789abcdef0123456789',
      title: 'Prueba',
      author: 'Autora',
      langs: ['spa'],
      chapters,
      images: new Map([['x', { data: new Uint8Array([137, 80, 78, 71]), mime: 'image/png' }]]),
    });
    // "mimetype" va primero y sin comprimir
    expect(new TextDecoder().decode(bytes.slice(30, 38))).toBe('mimetype');
    expect(new TextDecoder().decode(bytes.slice(38, 58))).toBe('application/epub+zip');
    const zip = await JSZip.loadAsync(bytes);
    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    expect(opf).toContain('<dc:language>es</dc:language>');
    expect(opf).toContain('images/i0001.png');
    const nav = await zip.file('OEBPS/nav.xhtml')!.async('string');
    expect(nav).toContain('epub:type="page-list"');
    expect(nav).toMatch(/<li><a href="text\/ch001.xhtml">Inicio<\/a><ol><li><a href="text\/ch002.xhtml">Sub<\/a><\/li><\/ol><\/li><\/ol>/);
    const ch1 = await zip.file('OEBPS/text/ch001.xhtml')!.async('string');
    expect(ch1).toContain('Hola &lt;mundo&gt; &amp; &quot;amigos&quot;');
    const ch2 = await zip.file('OEBPS/text/ch002.xhtml')!.async('string');
    expect(ch2).toContain('<p class="running">Cabecera</p>');
  });
  it('marca el árabe de derecha a izquierda', async () => {
    const bytes = await buildEpub({ id: 'ff', title: 'كتاب', author: '', langs: ['ara'], chapters, images: new Map() });
    const zip = await JSZip.loadAsync(bytes);
    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    expect(opf).toContain('page-progression-direction="rtl"');
    const ch1 = await zip.file('OEBPS/text/ch001.xhtml')!.async('string');
    expect(ch1).toContain('dir="rtl"');
    expect(ch1).toContain('<p dir="ltr">');
  });
});
