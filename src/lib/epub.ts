import JSZip from 'jszip';
import type { Block, Chapter, Dir, Lang, TextBlock } from './types';

export interface EpubImage {
  data: Uint8Array | ArrayBuffer | Blob;
  mime: string;
}

export interface EpubInput {
  /** Identificador estable (hex) del libro */
  id: string;
  title: string;
  author: string;
  langs: Lang[];
  chapters: Chapter[];
  images: Map<string, EpubImage>;
  cover?: EpubImage;
  modified?: Date;
}

const BCP47: Record<Lang, string> = { spa: 'es', eng: 'en', ara: 'ar' };

/** Textos que el EPUB añade, en el idioma principal del libro. */
export const EPUB_LABELS: Record<Lang, { contents: string; cover: string; start: string; untitled: string; chapter: (n: number) => string; image: (n: number) => string; pages: (a: number, b: number) => string }> = {
  spa: { contents: 'Índice', cover: 'Portada', start: 'Inicio', untitled: 'Sin título', chapter: (n) => 'Capítulo ' + n, image: (n) => 'Imagen de la página ' + n, pages: (a, b) => 'Páginas ' + a + '–' + b },
  eng: { contents: 'Contents', cover: 'Cover', start: 'Start', untitled: 'Untitled', chapter: (n) => 'Chapter ' + n, image: (n) => 'Image from page ' + n, pages: (a, b) => 'Pages ' + a + '–' + b },
  ara: { contents: 'المحتويات', cover: 'الغلاف', start: 'البداية', untitled: 'بلا عنوان', chapter: (n) => 'الفصل ' + n, image: (n) => 'صورة من الصفحة ' + n, pages: (a, b) => 'الصفحات ' + a + '–' + b },
};
const INVALID_XML = /[\u{0}-\u{8}\u{B}\u{C}\u{E}-\u{1F}\u{FFFE}\u{FFFF}]/gu;

export const esc = (s: string) =>
  s.replace(INVALID_XML, '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');

const ext = (mime: string) => (mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg');

function uuidFrom(hex: string): string {
  const h = (hex.replace(/[^0-9a-f]/giu, '') + '0'.repeat(32)).slice(0, 32).toLowerCase();
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-5' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20, 32);
}

const CSS = 'body { margin: 0 4%; line-height: 1.55; }\n' +
  'p { margin: 0 0 0.6em; }\n' +
  'h1 { font-size: 1.6em; line-height: 1.25; margin: 1.2em 0 1em; text-align: center; }\n' +
  'h2 { font-size: 1.25em; line-height: 1.3; margin: 1.2em 0 0.6em; }\n' +
  'p.running { font-size: 0.7em; color: #888888; text-align: center; margin: 0.3em 0; }\n' +
  'figure.img { margin: 1em 0; text-align: center; }\n' +
  'figure.img img { max-width: 100%; height: auto; }\n' +
  'section.cover { margin: 0; padding: 0; text-align: center; }\n' +
  'section.cover img { max-width: 100%; max-height: 98vh; }\n';

function xhtml(title: string, lang: string, dir: Dir, body: string, css = '../style.css'): string {
  return '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n' +
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="' + lang + '" lang="' + lang + '" dir="' + dir + '">\n' +
    '<head>\n<meta charset="utf-8"/>\n<title>' + esc(title) + '</title>\n<link rel="stylesheet" type="text/css" href="' + css + '"/>\n</head>\n' +
    '<body>\n' + body + '\n</body>\n</html>\n';
}

function blockHtml(b: Block, bookDir: Dir, imgPath: (id: string) => string | undefined, h1: boolean, alt: (n: number) => string): string {
  const dirAttr = (d: Dir) => (d !== bookDir ? ' dir="' + d + '"' : '');
  switch (b.kind) {
    case 'pagebreak':
      return '<span epub:type="pagebreak" role="doc-pagebreak" id="page-' + b.page + '" aria-label="' + b.page + '"></span>';
    case 'running':
      return '<p class="running"' + dirAttr(b.dir) + '>' + esc(b.text) + '</p>';
    case 'h':
      return h1 ? '<h1' + dirAttr(b.dir) + '>' + esc(b.text) + '</h1>' : '<h2' + dirAttr(b.dir) + '>' + esc(b.text) + '</h2>';
    case 'p':
      return '<p' + dirAttr(b.dir) + '>' + esc(b.text) + '</p>';
    case 'img': {
      const src = imgPath(b.imgId);
      return src ? '<figure class="img"><img src="' + src + '" alt="' + esc(alt(b.page)) + '"/></figure>' : '';
    }
  }
}

/** Genera un EPUB 3 válido (con toc.ncx para lectores antiguos). */
export async function buildEpub(input: EpubInput): Promise<Uint8Array> {
  const langs = input.langs.length ? input.langs : (['spa'] as Lang[]);
  const lang = BCP47[langs[0]];
  const dir: Dir = langs[0] === 'ara' ? 'rtl' : 'ltr';
  const L = EPUB_LABELS[langs[0]];
  const title = input.title.trim() || L.untitled;
  const modified = (input.modified ?? new Date()).toISOString().replace(/\.\d{3}Z$/u, 'Z');
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml',
    '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n' +
    '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n</container>\n');
  const oe = zip.folder('OEBPS')!;
  oe.file('style.css', CSS);

  const manifest: string[] = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="style.css" media-type="text/css"/>',
  ];
  const spine: string[] = [];

  // Imágenes usadas
  const used = new Set<string>();
  for (const ch of input.chapters) for (const b of ch.blocks) if (b.kind === 'img' && input.images.has(b.imgId)) used.add(b.imgId);
  const imgFile = new Map<string, string>();
  let n = 0;
  for (const id of used) {
    const im = input.images.get(id)!;
    const name = 'images/i' + String(++n).padStart(4, '0') + '.' + ext(im.mime);
    imgFile.set(id, name);
    oe.file(name, im.data);
    manifest.push('<item id="img' + n + '" href="' + name + '" media-type="' + im.mime + '"/>');
  }

  if (input.cover) {
    const name = 'images/cover.' + ext(input.cover.mime);
    oe.file(name, input.cover.data);
    manifest.push('<item id="cover-image" href="' + name + '" media-type="' + input.cover.mime + '" properties="cover-image"/>');
    oe.file('cover.xhtml', xhtml(title, lang, dir,
      '<section epub:type="cover" class="cover"><img src="' + name + '" alt="' + esc(L.cover) + '"/></section>', 'style.css'));
    manifest.push('<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="cover"/>');
  }

  const files: string[] = [];
  const pageList: string[] = [];
  input.chapters.forEach((ch, i) => {
    const name = 'text/ch' + String(i + 1).padStart(3, '0') + '.xhtml';
    files.push(name);
    const firstHead = ch.blocks.find((b) => b.kind === 'h') as TextBlock | undefined;
    const headIsTitle = !!firstHead && firstHead.text.trim() === ch.title.trim();
    let usedH1 = false;
    const parts = ch.blocks.map((b) => {
      if (b.kind === 'pagebreak') pageList.push('<li><a href="' + name + '#page-' + b.page + '">' + b.page + '</a></li>');
      const isH1 = headIsTitle && !usedH1 && b === firstHead;
      if (isH1) usedH1 = true;
      return blockHtml(b, dir, (id) => (imgFile.has(id) ? '../' + imgFile.get(id) : undefined), isH1, L.image);
    });
    oe.file(name, xhtml(ch.title, lang, dir, '<section epub:type="chapter" role="doc-chapter">\n' + parts.filter(Boolean).join('\n') + '\n</section>'));
    manifest.push('<item id="ch' + (i + 1) + '" href="' + name + '" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="ch' + (i + 1) + '"/>');
  });

  // Índice anidado por profundidad
  let toc = '<ol>';
  let depth = 0;
  let openLi = false;
  input.chapters.forEach((ch, i) => {
    const d = i === 0 ? 0 : Math.max(0, Math.min(ch.depth, depth + 1));
    if (d > depth) {
      toc += '<ol>';
      openLi = false;
    }
    while (d < depth) {
      toc += '</li></ol>';
      depth--;
    }
    if (openLi) toc += '</li>';
    depth = d;
    toc += '<li><a href="' + files[i] + '">' + esc(ch.title || L.chapter(i + 1)) + '</a>';
    openLi = true;
  });
  while (depth > 0) {
    toc += '</li></ol>';
    depth--;
  }
  toc += '</li></ol>';
  const landmarks = '<nav epub:type="landmarks" hidden=""><ol>' +
    (input.cover ? '<li><a epub:type="cover" href="cover.xhtml">' + esc(L.cover) + '</a></li>' : '') +
    '<li><a epub:type="bodymatter" href="' + files[0] + '">' + esc(L.start) + '</a></li></ol></nav>';
  oe.file('nav.xhtml', xhtml(title, lang, dir,
    '<nav epub:type="toc" id="toc" role="doc-toc"><h1>' + esc(L.contents) + '</h1>' + toc + '</nav>\n' +
    (pageList.length ? '<nav epub:type="page-list" id="page-list" hidden=""><ol>' + pageList.join('') + '</ol></nav>\n' : '') +
    landmarks, 'style.css'));

  const ncxPoints = input.chapters.map((ch, i) =>
    '<navPoint id="np' + (i + 1) + '" playOrder="' + (i + 1) + '"><navLabel><text>' + esc(ch.title || L.chapter(i + 1)) +
    '</text></navLabel><content src="' + files[i] + '"/></navPoint>').join('\n');
  const uid = 'urn:uuid:' + uuidFrom(input.id);
  oe.file('toc.ncx', '<?xml version="1.0" encoding="utf-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">\n' +
    '<head><meta name="dtb:uid" content="' + uid + '"/></head>\n<docTitle><text>' + esc(title) + '</text></docTitle>\n<navMap>\n' + ncxPoints + '\n</navMap>\n</ncx>\n');

  const opf = '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="' + lang + '" dir="' + dir + '">\n' +
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
    '<dc:identifier id="bookid">' + uid + '</dc:identifier>\n' +
    '<dc:title>' + esc(title) + '</dc:title>\n' +
    (input.author.trim() ? '<dc:creator>' + esc(input.author.trim()) + '</dc:creator>\n' : '') +
    langs.map((l) => '<dc:language>' + BCP47[l] + '</dc:language>\n').join('') +
    '<meta property="dcterms:modified">' + modified + '</meta>\n' +
    (input.cover ? '<meta name="cover" content="cover-image"/>\n' : '') +
    '</metadata>\n<manifest>\n' + manifest.join('\n') + '\n</manifest>\n' +
    '<spine toc="ncx"' + (dir === 'rtl' ? ' page-progression-direction="rtl"' : '') + '>\n' + spine.join('\n') + '\n</spine>\n</package>\n';
  oe.file('content.opf', opf);

  return zip.generateAsync({ type: 'uint8array', mimeType: 'application/epub+zip', compression: 'DEFLATE' });
}
