// Valida con EPUBCheck (W3C) todos los EPUB de out/. Necesita Java 11 o superior.
// Descarga EPUBCheck la primera vez en .epubcheck/. Uso: node scripts/epubcheck.mjs [archivo.epub...]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';

const VERSION = '5.4.0';
const root = new URL('..', import.meta.url).pathname;
const dir = root + '.epubcheck/';
const jar = dir + 'epubcheck-' + VERSION + '/epubcheck.jar';
if (!existsSync(jar)) {
  mkdirSync(dir, { recursive: true });
  const url = 'https://github.com/w3c/epubcheck/releases/download/v' + VERSION + '/epubcheck-' + VERSION + '.zip';
  console.log('Descargando EPUBCheck ' + VERSION + '…');
  const res = await fetch(url);
  if (!res.ok) throw new Error('No se pudo descargar ' + url + ': ' + res.status);
  const zip = await JSZip.loadAsync(await res.arrayBuffer());
  for (const [name, f] of Object.entries(zip.files)) {
    if (f.dir) continue;
    const path = dir + name;
    mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true });
    writeFileSync(path, await f.async('uint8array'));
  }
}
const java = process.env.JAVA ?? 'java';
const files = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(root + 'out').filter((f) => f.endsWith('.epub')).map((f) => root + 'out/' + f);
let bad = 0;
for (const f of files) {
  try {
    execFileSync(java, ['-jar', jar, '-q', f], { stdio: 'pipe' });
    console.log('OK    ' + f.split('/').pop());
  } catch (e) {
    bad++;
    console.log('FALLO ' + f.split('/').pop() + '\n' + String(e.stdout || '') + String(e.stderr || ''));
  }
}
process.exit(bad ? 1 : 0);
