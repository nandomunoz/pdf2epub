// Prueba de extremo a extremo: abre la web compilada, convierte cada PDF de tests/fixtures
// y guarda los EPUB en out/. Comprueba que el texto esperado está dentro.
// Uso: npm run build && node scripts/e2e.mjs [nombre...]   (PW_CHANNEL=chrome para usar Chrome)
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import JSZip from 'jszip';

const root = new URL('..', import.meta.url).pathname;
const OUT = root + 'out/';
await mkdir(OUT + 'screens', { recursive: true });

const EXPECT = {
  'text-es': ['imprenta', 'Capítulo 2'],
  'text-en': ['printing', 'Chapter 2'],
  'text-ar': ['المطبعة', 'الفصل الثاني'],
  'scan-es': ['copistas', 'imprenta'],
  'scan-en': ['Scribes', 'press'],
  'scan-ar': ['الورق', 'المطبعة'],
};

const only = process.argv.slice(2);
const files = (await readdir(root + 'tests/fixtures')).filter((f) => f.endsWith('.pdf')).map((f) => f.replace(/\.pdf$/, '')).filter((n) => !only.length || only.includes(n));

const server = spawn(process.execPath, [root + 'node_modules/vite/bin/vite.js', 'preview', '--port', '4173', '--strictPort'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('vite preview no arranca')), 30000);
  server.stdout.on('data', (d) => String(d).includes('4173') && (clearTimeout(t), res()));
});

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
let failed = 0;
try {
  // Capturas del landing: cada idioma en cada modo de color
  if (!only.length) {
    for (const lang of ['es', 'en', 'ar']) {
      for (const mode of ['light', 'dark', 'high-contrast']) {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        await ctx.addInitScript((m) => localStorage.setItem('luz-theme', m), mode);
        const page = await ctx.newPage();
        await page.goto('http://localhost:4173/pdf2epub/?lang=' + lang);
        await page.locator('.footer').waitFor();
        await page.screenshot({ path: OUT + 'screens/0-landing-' + lang + '-' + mode + '.png', fullPage: true });
        await ctx.close();
      }
    }
  }
  for (const name of files) {
    const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const t0 = Date.now();
    await page.goto('http://localhost:4173/pdf2epub/?lang=es');
    if (name === files[0]) await page.screenshot({ path: OUT + 'screens/1-inicio.png', fullPage: true });
    await page.setInputFiles('input[type=file][accept^="application/pdf"]', root + 'tests/fixtures/' + name + '.pdf');
    const go = page.getByRole('button', { name: /^(Convertir|Seguir convirtiendo)$/ });
    await go.waitFor({ timeout: 180000 });
    await page.screenshot({ path: OUT + 'screens/2-ajustes-' + name + '.png', fullPage: true });
    await go.click();
    const dlBtn = page.getByRole('button', { name: 'Descargar EPUB' });
    const alert = page.locator('.luz-alert--error');
    await Promise.race([dlBtn.waitFor({ timeout: 900000 }), alert.waitFor({ timeout: 900000 })]);
    if (await alert.isVisible()) throw new Error(name + ': ' + (await alert.innerText()));
    await page.screenshot({ path: OUT + 'screens/3-revision-' + name + '.png', fullPage: true });
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), dlBtn.click()]);
    const target = OUT + name + '.epub';
    await dl.saveAs(target);
    const zip = await JSZip.loadAsync(await readFile(target));
    const texts = await Promise.all(Object.keys(zip.files).filter((f) => f.endsWith('.xhtml')).sort().map((f) => zip.file(f).async('string')));
    const all = texts.join('\n');
    const missing = EXPECT[name]?.filter((w) => !all.includes(w)) ?? [];
    const chapters = Object.keys(zip.files).filter((f) => /text\/ch\d+\.xhtml$/.test(f)).length;
    const imgs = Object.keys(zip.files).filter((f) => /images\/i\d+/.test(f)).length;
    const running = (all.match(/class="running"/g) || []).length;
    const ok = !missing.length && !errors.length;
    if (!ok) failed++;
    console.log((ok ? 'OK   ' : 'FALLO') + ' ' + name + ' · ' + Math.round((Date.now() - t0) / 1000) + ' s · capítulos ' + chapters + ' · imágenes ' + imgs + ' · cabeceras/pies ' + running +
      (missing.length ? ' · falta: ' + missing.join(', ') : '') + (errors.length ? ' · errores: ' + errors.join(' | ') : ''));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
