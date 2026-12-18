// Genera los PDF de prueba en tests/fixtures: texto y escaneado × español, inglés y árabe.
// Uso: node scripts/make-samples.mjs   (necesita Chromium de Playwright o Chrome: PW_CHANNEL=chrome)
import { chromium } from 'playwright';
import { PDFDocument, degrees } from 'pdf-lib';
import { mkdir, writeFile } from 'node:fs/promises';

const OUT = new URL('../tests/fixtures/', import.meta.url);
await mkdir(OUT, { recursive: true });

const TEXT = {
  es: {
    lang: 'es', dir: 'ltr', running: 'Historia breve de los libros',
    chapters: [
      ['Capítulo 1. El papel', 'La historia del libro empieza mucho antes de la imprenta. Durante siglos, los textos se copiaban a mano en monasterios y talleres, y cada ejemplar era una pieza única que podía tardar meses en terminarse. Los copistas trabajaban con tinta, pluma y una paciencia enorme, y no era raro que añadieran comentarios en los márgenes. Cuando el papel llegó a Europa desde el mundo árabe, el coste de los libros bajó de forma notable y la lectura empezó a extenderse fuera de los conventos.'],
      ['Capítulo 2. La imprenta', 'Con la imprenta de tipos móviles todo cambió en pocas décadas. Un taller podía producir cientos de copias iguales en el tiempo que antes se tardaba en copiar una sola. Las ciudades con imprenta se convirtieron en centros de conocimiento, y los precios siguieron bajando. Aparecieron los primeros catálogos, las ferias de libros y los editores tal como los conocemos hoy, que elegían qué textos merecían llegar a los lectores.'],
      ['Capítulo 3. La pantalla', 'Hoy muchos libros se leen en una pantalla. El formato EPUB permite que el texto se adapte al tamaño del dispositivo, que el lector cambie la letra y que el libro ocupe muy poco espacio. Sin embargo, una gran parte del patrimonio escrito sigue guardada en archivos PDF, pensados para imprimir y no para leer en un móvil, y por eso convertirlos sigue siendo útil.'],
    ],
  },
  en: {
    lang: 'en', dir: 'ltr', running: 'A Short History of Books',
    chapters: [
      ['Chapter 1. Paper', 'The history of the book begins long before the printing press. For centuries, texts were copied by hand in monasteries and workshops, and every copy was a unique object that could take months to finish. Scribes worked with ink, quill and great patience, and they often wrote notes in the margins. When paper arrived in Europe from the Arab world, the cost of books fell sharply and reading began to spread beyond the cloisters.'],
      ['Chapter 2. The Press', 'With movable type everything changed within a few decades. A single workshop could produce hundreds of identical copies in the time it once took to copy one. Cities with a press became centres of learning, and prices kept falling. The first catalogues, book fairs and publishers as we know them appeared, choosing which texts deserved to reach their readers.'],
      ['Chapter 3. The Screen', 'Today many books are read on a screen. The EPUB format lets the text adapt to the size of the device, lets the reader change the font and takes very little space. Yet a large part of our written heritage is still stored as PDF files, designed for printing rather than for reading on a phone, which is why converting them is still useful.'],
    ],
  },
  ar: {
    lang: 'ar', dir: 'rtl', running: 'تاريخ موجز للكتب',
    chapters: [
      ['الفصل الأول: الورق', 'يبدأ تاريخ الكتاب قبل الطباعة بزمن طويل. فقد كانت النصوص تنسخ باليد في المكتبات والورش لقرون عديدة، وكانت كل نسخة قطعة فريدة قد يستغرق إتمامها شهورا. وكان النساخ يعملون بالحبر والقلم وبصبر كبير، وكثيرا ما كتبوا تعليقاتهم في الهوامش. ولما انتقلت صناعة الورق من العالم العربي إلى أوروبا انخفضت تكلفة الكتب انخفاضا كبيرا وانتشرت القراءة.'],
      ['الفصل الثاني: المطبعة', 'ومع الطباعة بالحروف المتحركة تغير كل شيء في بضعة عقود. فقد صار بوسع الورشة الواحدة أن تنتج مئات النسخ المتطابقة في الوقت الذي كانت تنسخ فيه نسخة واحدة. وأصبحت المدن التي فيها مطبعة مراكز للمعرفة، واستمرت الأسعار في الانخفاض، وظهرت الفهارس الأولى ومعارض الكتب.'],
      ['الفصل الثالث: الشاشة', 'واليوم تقرأ كتب كثيرة على الشاشة. فصيغة الكتاب الإلكتروني تسمح للنص بأن يتكيف مع حجم الجهاز، وللقارئ بأن يغير الخط، ولا تشغل إلا مساحة صغيرة. ومع ذلك فإن جزءا كبيرا من التراث المكتوب ما زال محفوظا في ملفات معدة للطباعة لا للقراءة على الهاتف.'],
    ],
  },
};

const css = (dir) => 'body{font-family:"DejaVu Serif","Noto Naskh Arabic","Noto Sans Arabic",serif;font-size:13pt;line-height:1.5;margin:0;direction:' + dir + '}' +
  'h1{font-size:22pt;margin:0 0 14pt}p{margin:0 0 10pt;text-align:justify;text-indent:1.5em}' +
  '.chapter{break-before:page}.chapter:first-child{break-before:auto}' +
  'table{border-collapse:collapse;margin:12pt 0}td,th{border:1px solid #444;padding:4pt 14pt}' +
  '.cols{column-count:2;column-gap:28pt}figure{margin:12pt 0;text-align:center}';

function bodyHtml(t, withExtras) {
  return t.chapters.map(([h, p], i) =>
    '<section class="chapter"><h1>' + h + '</h1>' +
    '<p>' + p + '</p><p>' + p + '</p>' +
    (withExtras && i === 0 ? '<figure><img src="' + picture() + '" width="260" height="160" alt=""></figure>' : '') +
    (withExtras && i === 1 ? '<table><tr><th>A</th><th>B</th><th>C</th></tr><tr><td>1450</td><td>200</td><td>30</td></tr><tr><td>1500</td><td>900</td><td>45</td></tr><tr><td>1550</td><td>4000</td><td>70</td></tr></table>' : '') +
    (withExtras && i === 2 ? '<div class="cols"><p>' + p + '</p><p>' + p + '</p></div>' : '') +
    '<p>' + p + '</p></section>').join('');
}

// Imagen PNG sencilla (degradado) como data URL, hecha en el navegador
let PIC = '';
const picture = () => PIC;

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const page = await browser.newPage();
PIC = await page.evaluate(() => {
  const c = document.createElement('canvas');
  c.width = 520; c.height = 320;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 520, 320);
  gr.addColorStop(0, '#1d4ed8'); gr.addColorStop(1, '#f59e0b');
  g.fillStyle = gr; g.fillRect(0, 0, 520, 320);
  g.fillStyle = '#fff'; g.beginPath(); g.arc(260, 160, 90, 0, Math.PI * 2); g.fill();
  return c.toDataURL('image/png');
});

for (const [code, t] of Object.entries(TEXT)) {
  // PDF de texto, con cabecera y número de página repetidos
  await page.setContent('<!doctype html><html lang="' + t.lang + '" dir="' + t.dir + '"><head><meta charset="utf-8"><style>' + css(t.dir) + '</style></head><body>' + bodyHtml(t, true) + '</body></html>');
  const pdf = await page.pdf({
    format: 'A5', margin: { top: '22mm', bottom: '20mm', left: '16mm', right: '16mm' }, displayHeaderFooter: true,
    headerTemplate: '<div style="font-size:8pt;width:100%;text-align:center;font-family:serif">' + t.running + '</div>',
    footerTemplate: '<div style="font-size:8pt;width:100%;text-align:center;font-family:serif"><span class="pageNumber"></span></div>',
  });
  const doc = await PDFDocument.load(pdf);
  doc.setTitle(t.running);
  doc.setAuthor('Muestra de pdf2epub');
  await writeFile(new URL('text-' + code + '.pdf', OUT), await doc.save());

  // PDF escaneado: cada página es una foto ligeramente torcida, con ruido y bordes
  const shotPage = await browser.newPage({ viewport: { width: 874, height: 1240 }, deviceScaleFactor: 2 });
  const scan = await PDFDocument.create();
  for (let i = 0; i < 2; i++) {
    const [h, p] = t.chapters[i];
    const noise = Array.from({ length: 160 }, (_, k) => '<i style="position:absolute;left:' + ((k * 97) % 860) + 'px;top:' + ((k * 263) % 1230) + 'px;width:2px;height:2px;background:#555"></i>').join('');
    await shotPage.setContent('<!doctype html><html lang="' + t.lang + '" dir="' + t.dir + '"><head><meta charset="utf-8"><style>' + css(t.dir) +
      'html{background:#222}body{background:#f3f0e8;margin:18px 22px 0 14px;padding:70px 64px;height:1100px;position:relative;transform:rotate(' + (i ? -1.3 : 1.1) + 'deg);filter:contrast(.9) blur(.35px)}</style></head><body>' +
      noise + '<h1>' + h + '</h1><p>' + p + '</p><p>' + p + '</p><div style="position:absolute;bottom:40px;left:0;right:0;text-align:center;font-size:10pt">' + (i + 1) + '</div></body></html>');
    const png = await shotPage.screenshot({ type: 'png' });
    const img = await scan.embedPng(png);
    const pg = scan.addPage([419.5, 595.3]);
    pg.drawImage(img, { x: 0, y: 0, width: 419.5, height: 595.3, rotate: degrees(0) });
  }
  await writeFile(new URL('scan-' + code + '.pdf', OUT), await scan.save());
  await shotPage.close();
  console.log('ok', code);
}

// Iconos de la PWA a partir del SVG
const icon = await browser.newPage({ viewport: { width: 512, height: 512 } });
const svg = (await import('node:fs')).readFileSync(new URL('../public/icon.svg', import.meta.url), 'utf8');
for (const [name, size, pad] of [['icon-192.png', 192, 0], ['icon-512.png', 512, 0], ['icon-maskable-512.png', 512, 64]]) {
  await icon.setViewportSize({ width: size, height: size });
  await icon.setContent('<html><body style="margin:0;background:#0f2f6b"><div style="padding:' + (pad * size / 512) + 'px;box-sizing:border-box;width:' + size + 'px;height:' + size + 'px">' + svg.replace('<svg ', '<svg width="100%" height="100%" ') + '</div></body></html>');
  await icon.screenshot({ path: new URL('../public/' + name, import.meta.url).pathname });
}
await browser.close();
