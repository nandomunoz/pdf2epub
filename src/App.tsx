import { useEffect, useMemo, useRef, useState } from 'react';
import type { ConvertSettings, Lang, OcrSettings, PageResult } from './lib/types';
import {
  analyze, convert, makeEpub, pageText, previewImage, reprocess, saveEdited, terminatePool,
  type Analysis, type CoverChoice, type Progress,
} from './lib/convert';
import * as db from './lib/db';

type Step = 'pick' | 'analyzing' | 'ready' | 'converting' | 'review';

const LANGS: { code: Lang; name: string }[] = [
  { code: 'spa', name: 'Español' },
  { code: 'eng', name: 'Inglés' },
  { code: 'ara', name: 'Árabe' },
];
const langName = (l: Lang) => LANGS.find((x) => x.code === l)?.name ?? l;
const DOUBTFUL = 80;

function fmtTime(s: number): string {
  if (!isFinite(s) || s <= 0) return '';
  const m = Math.round(s / 60);
  if (m < 1) return 'menos de un minuto';
  if (m < 60) return m === 1 ? '1 minuto' : m + ' minutos';
  const h = Math.floor(m / 60);
  return h + ' h ' + (m % 60) + ' min';
}

export default function App() {
  const [step, setStep] = useState<Step>('pick');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [a, setA] = useState<Analysis | null>(null);
  const [settings, setSettings] = useState<ConvertSettings | null>(null);
  const [cover, setCover] = useState<CoverChoice>({ kind: 'first' });
  const [progress, setProgress] = useState<Progress | null>(null);
  const [eta, setEta] = useState('');
  const [pages, setPages] = useState<PageResult[]>([]);
  const [busy, setBusy] = useState('');
  const abort = useRef<AbortController | null>(null);

  async function openFile(file: File) {
    setError('');
    if (!/pdf$/iu.test(file.type) && !/\.pdf$/iu.test(file.name)) {
      setError('Ese archivo no es un PDF. Elige un archivo que termine en .pdf.');
      return;
    }
    setStep('analyzing');
    try {
      const res = await analyze(file, setStatus);
      setA(res);
      setSettings(res.book.settings);
      setStep('ready');
    } catch (e) {
      console.error(e);
      setError('No se ha podido abrir el PDF. Puede que esté dañado o protegido con contraseña.');
      setStep('pick');
    }
  }

  async function start() {
    if (!a || !settings) return;
    if (!settings.langs.length) {
      setError('Elige al menos un idioma.');
      return;
    }
    setError('');
    a.book.settings = settings;
    abort.current = new AbortController();
    setStep('converting');
    let lock: any = null;
    try {
      lock = await (navigator as any).wakeLock?.request('screen');
    } catch {
      /* sin bloqueo de pantalla */
    }
    const t0 = performance.now();
    let first: number | null = null;
    try {
      await convert(a, (p) => {
        setProgress(p);
        if (first == null) first = p.done;
        const did = p.done - first;
        const secs = (performance.now() - t0) / 1000;
        setEta(did > 2 ? fmtTime((secs / did) * (p.total - p.done)) : '');
      }, abort.current.signal, (s, pr) => setStatus(s.includes('load') ? 'Descargando el reconocimiento de texto (' + Math.round(pr * 100) + ' %)…' : 'Preparando el reconocimiento de texto…'));
      if (abort.current.signal.aborted) {
        setStep('ready');
        setA({ ...a, done: (await db.donePages(a.book.id)).size });
      } else {
        await terminatePool();
        await loadReview();
      }
    } catch (e) {
      console.error(e);
      setError('La conversión se ha parado por un error. Lo hecho está guardado: pulsa Convertir para seguir. Detalle: ' + String((e as Error)?.message || e));
      setStep('ready');
    } finally {
      lock?.release?.().catch?.(() => undefined);
    }
  }

  async function loadReview() {
    if (!a) return;
    setPages(await db.getPages(a.book.id));
    setStep('review');
  }

  async function download() {
    if (!a) return;
    setBusy('Montando el EPUB…');
    try {
      const blob = await makeEpub(a, cover);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = (a.book.settings.title || 'libro').replace(/[\\/:*?"<>|]+/gu, ' ').trim() + '.epub';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setBusy('');
    } catch (e) {
      console.error(e);
      setBusy('');
      setError('No se ha podido crear el EPUB. Detalle: ' + String((e as Error)?.message || e));
    }
  }

  async function restart() {
    if (!a) return;
    await db.deleteBook(a.book.id);
    setA({ ...a, done: 0 });
  }

  function reset() {
    (a?.pdf as any)?.loadingTask?.destroy?.();
    setA(null);
    setSettings(null);
    setPages([]);
    setProgress(null);
    setCover({ kind: 'first' });
    setStep('pick');
  }

  return (
    <>
      <header className="app-header">
        <div className="o-container o-row">
          <img src={import.meta.env.BASE_URL + 'icon.svg'} alt="" width="32" height="32" />
          <p className="app-header__name">PDF a EPUB</p>
        </div>
      </header>
      <main id="main" className="o-container app-main o-stack" tabIndex={-1}>
        {error && (
          <div className="luz-alert luz-alert--error" role="alert">
            <div>
              <div className="luz-alert__title">Algo ha fallado</div>
              <div className="luz-alert__body">{error}</div>
            </div>
          </div>
        )}
        {step === 'pick' && <Pick onFile={openFile} />}
        {step === 'analyzing' && (
          <section className="o-stack" aria-live="polite">
            <h1>Preparando tu PDF</h1>
            <p>{status}</p>
            <progress className="luz-progress big-progress" aria-label={status} />
          </section>
        )}
        {step === 'ready' && a && settings && (
          <Ready a={a} s={settings} setS={setSettings} cover={cover} setCover={setCover} onStart={start} onRestart={restart} onCancel={reset} />
        )}
        {step === 'converting' && a && (
          <Converting p={progress} eta={eta} status={status} onStop={() => abort.current?.abort()} />
        )}
        {step === 'review' && a && (
          <Review a={a} pages={pages} setPages={setPages} busy={busy} onDownload={download} onAnother={reset} />
        )}
      </main>
    </>
  );
}

function Pick({ onFile }: { onFile: (f: File) => void }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <section className="app-hero">
        <h1>Convierte tus PDF en libros EPUB</h1>
        <p>Sirve con PDF de texto y con PDF escaneados, en español, inglés o árabe. El EPUB se adapta a la pantalla de tu móvil o de tu lector.</p>
      </section>
      <div
        className="drop"
        data-over={over}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f) onFile(f);
        }}
      >
        <p>Arrastra aquí tu PDF o elígelo de tu dispositivo.</p>
        <button className="luz-btn luz-btn--primary luz-btn--lg" type="button" onClick={() => input.current?.click()}>
          Elegir un PDF
        </button>
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          className="u-sr-only"
          aria-label="Elegir un PDF"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
            e.target.value = '';
          }}
        />
      </div>
      <ul className="facts">
        <li>
          <strong>Privado</strong>Tu PDF no sale de tu dispositivo. No hay cuentas ni servidores.
        </li>
        <li>
          <strong>También escaneados</strong>Si una página es una foto, la app lee el texto de la imagen.
        </li>
        <li>
          <strong>Sigue donde lo dejaste</strong>Si cierras la página a mitad, al abrir el mismo PDF continúa desde ahí.
        </li>
      </ul>
    </>
  );
}

function Ready(props: {
  a: Analysis;
  s: ConvertSettings;
  setS: (s: ConvertSettings) => void;
  cover: CoverChoice;
  setCover: (c: CoverChoice) => void;
  onStart: () => void;
  onRestart: () => void;
  onCancel: () => void;
}) {
  const { a, s, setS, cover, setCover } = props;
  const set = <K extends keyof ConvertSettings>(k: K, v: ConvertSettings[K]) => setS({ ...s, [k]: v });
  const toggleLang = (l: Lang, on: boolean) => set('langs', on ? [...s.langs.filter((x) => x !== l), l] : s.langs.filter((x) => x !== l));
  const [coverUrl, setCoverUrl] = useState('');
  useEffect(() => {
    let url = '';
    if (cover.kind === 'first') previewImage(a, 1).then((u) => setCoverUrl((url = u)));
    else if (cover.kind === 'file') setCoverUrl((url = URL.createObjectURL(cover.file)));
    else setCoverUrl('');
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [a, cover]);
  const sampleTotal = a.sample.text + a.sample.ocr;
  return (
    <>
      <h1>{a.book.fileName}</h1>
      <div className="luz-tool">
        <form
          className="luz-tool__settings o-stack"
          aria-labelledby="settings-title"
          onSubmit={(e) => {
            e.preventDefault();
            props.onStart();
          }}
        >
          <h2 id="settings-title">Datos del libro</h2>
          <div className="luz-field">
            <label className="luz-field__label" htmlFor="title">Título</label>
            <input className="luz-input" id="title" dir="auto" value={s.title} onChange={(e) => set('title', e.target.value)} />
          </div>
          <div className="luz-field">
            <label className="luz-field__label" htmlFor="author">Autor</label>
            <input className="luz-input" id="author" dir="auto" value={s.author} onChange={(e) => set('author', e.target.value)} />
          </div>
          <fieldset>
            <legend>Idiomas del libro</legend>
            <div className="langs">
              {LANGS.map((l) => (
                <label key={l.code}>
                  <input type="checkbox" checked={s.langs.includes(l.code)} onChange={(e) => toggleLang(l.code, e.target.checked)} />
                  {l.name}
                </label>
              ))}
            </div>
            <p className="luz-field__helper">
              Detectado: {a.detected.map(langName).join(' y ')}. Marca solo los que salen en el libro: cuantos menos, mejor se lee.
            </p>
          </fieldset>
          <fieldset className="luz-choice">
            <legend>Portada</legend>
            <label>
              <input type="radio" name="cover" checked={cover.kind === 'first'} onChange={() => setCover({ kind: 'first' })} />
              <span>Primera página</span>
            </label>
            <label>
              <input type="radio" name="cover" checked={cover.kind === 'file'} onChange={() => document.getElementById('cover-file')?.click()} />
              <span>Mi imagen</span>
            </label>
            <label>
              <input type="radio" name="cover" checked={cover.kind === 'none'} onChange={() => setCover({ kind: 'none' })} />
              <span>Sin portada</span>
            </label>
          </fieldset>
          <input
            id="cover-file"
            type="file"
            accept="image/jpeg,image/png"
            className="u-sr-only"
            tabIndex={-1}
            aria-label="Imagen de portada"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setCover({ kind: 'file', file: f });
            }}
          />
          {coverUrl && <img className="cover-thumb" src={coverUrl} alt="Vista previa de la portada" />}
          <details>
            <summary>Opciones avanzadas</summary>
            <div className="o-stack">
              <label>
                <input type="checkbox" checked={s.forceOcr} onChange={(e) => set('forceOcr', e.target.checked)} /> Leer todas las páginas como imagen (OCR), aunque tengan texto
              </label>
              <div className="luz-field">
                <label className="luz-field__label" htmlFor="psm">Cómo está organizada la página</label>
                <select className="luz-select" id="psm" value={s.psm} onChange={(e) => set('psm', e.target.value as OcrSettings['psm'])}>
                  <option value="3">Detectar sola (columnas, títulos…)</option>
                  <option value="4">Una sola columna de texto</option>
                  <option value="6">Un único bloque de texto</option>
                </select>
              </div>
              <div className="luz-field">
                <label className="luz-field__label" htmlFor="pre">Limpieza de las imágenes escaneadas</label>
                <select className="luz-select" id="pre" value={s.preprocess} onChange={(e) => set('preprocess', e.target.value as OcrSettings['preprocess'])}>
                  <option value="full">Completa: enderezar, quitar manchas y bordes</option>
                  <option value="light">Suave: solo mejorar el contraste</option>
                  <option value="none">Ninguna</option>
                </select>
              </div>
              <div className="luz-field">
                <label className="luz-field__label" htmlFor="workers">Páginas a la vez</label>
                <input className="luz-input" id="workers" type="number" min={1} max={8} value={s.workers} onChange={(e) => set('workers', Math.max(1, Math.min(8, Number(e.target.value) || 1)))} />
                <p className="luz-field__helper">Más es más rápido, pero gasta más memoria. En un móvil, 1 o 2.</p>
              </div>
            </div>
          </details>
          <button className="luz-btn luz-btn--primary luz-btn--lg luz-btn--block" type="submit">
            {a.done > 0 ? 'Seguir convirtiendo' : 'Convertir'}
          </button>
          <button className="luz-btn luz-btn--ghost" type="button" onClick={props.onCancel}>
            Elegir otro PDF
          </button>
        </form>
        <section className="luz-tool__result o-stack" aria-labelledby="summary-title">
          <h2 id="summary-title">Lo que hemos visto</h2>
          <ul>
            <li>{a.book.numPages} páginas.</li>
            <li>
              De {sampleTotal} páginas de muestra, {a.sample.text} tienen texto y {a.sample.ocr} hay que leerlas como imagen.
            </li>
            <li>{a.book.outline.length ? 'Tiene índice: los capítulos saldrán de él.' : 'No tiene índice: buscaremos los títulos de los capítulos.'}</li>
          </ul>
          {a.sample.ocr > 0 && (
            <div className="luz-alert luz-alert--info">
              <div>
                <div className="luz-alert__title">Las páginas escaneadas tardan</div>
                <div className="luz-alert__body">
                  Cada página escaneada puede tardar de 5 a 30 segundos según tu equipo. Puedes dejarlo trabajando: lo hecho se guarda solo.
                </div>
              </div>
            </div>
          )}
          {a.done > 0 && (
            <div className="luz-alert luz-alert--success">
              <div>
                <div className="luz-alert__title">Ya tienes {a.done} de {a.book.numPages} páginas</div>
                <div className="luz-alert__body">Seguirás desde donde lo dejaste.</div>
                <button className="luz-btn luz-btn--ghost luz-btn--sm" type="button" onClick={props.onRestart}>
                  Empezar de cero
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

function Converting({ p, eta, status, onStop }: { p: Progress | null; eta: string; status: string; onStop: () => void }) {
  const label =
    !p ? 'Empezando…'
    : p.phase === 'text' ? 'Leyendo el texto del PDF'
    : p.phase === 'ocr-load' ? status || 'Preparando el reconocimiento de texto…'
    : 'Leyendo páginas escaneadas: ' + p.ocrDone + ' de ' + p.ocrTotal;
  return (
    <section className="o-stack" aria-labelledby="conv-title">
      <h1 id="conv-title">Convirtiendo</h1>
      <p aria-live="polite">{label}</p>
      <progress className="luz-progress big-progress" value={p?.done ?? 0} max={p?.total ?? 1} aria-label="Progreso de la conversión">
        {p ? Math.round((p.done / p.total) * 100) + ' %' : ''}
      </progress>
      <p>
        {p ? p.done + ' de ' + p.total + ' páginas' : ''}
        {eta ? ' · quedan unos ' + eta : ''}
      </p>
      <div className="luz-alert luz-alert--info">
        <div>
          <div className="luz-alert__title">Puedes parar cuando quieras</div>
          <div className="luz-alert__body">Cada página se guarda al terminarla. Si cierras la página, abre el mismo PDF y seguirá desde aquí.</div>
        </div>
      </div>
      <div>
        <button className="luz-btn luz-btn--secondary" type="button" onClick={onStop}>
          Pausar
        </button>
      </div>
    </section>
  );
}

function confidenceTag(r: PageResult) {
  if (r.source === 'text') return <span className="luz-tag luz-tag--gray">Texto del PDF</span>;
  if (r.edited) return <span className="luz-tag luz-tag--blue">Corregida a mano</span>;
  if (r.confidence >= DOUBTFUL) return <span className="luz-tag luz-tag--green">Bien ({r.confidence} %)</span>;
  if (r.confidence >= 60) return <span className="luz-tag luz-tag--yellow">Dudosa ({r.confidence} %)</span>;
  return <span className="luz-tag luz-tag--red">Mal ({r.confidence} %)</span>;
}

const isDoubtful = (r: PageResult) => r.source === 'ocr' && !r.edited && r.confidence < DOUBTFUL;

function Review(props: {
  a: Analysis;
  pages: PageResult[];
  setPages: (p: PageResult[]) => void;
  busy: string;
  onDownload: () => void;
  onAnother: () => void;
}) {
  const { a, pages } = props;
  const doubtful = pages.filter(isDoubtful);
  const [onlyDoubtful, setOnlyDoubtful] = useState(doubtful.length > 0);
  const [open, setOpen] = useState<PageResult | null>(null);
  const list = useMemo(() => (onlyDoubtful ? pages.filter(isDoubtful) : pages), [pages, onlyDoubtful]);
  const ocrCount = pages.filter((p) => p.source === 'ocr').length;
  const update = (r: PageResult) => {
    props.setPages(pages.map((p) => (p.page === r.page ? r : p)));
    setOpen(r);
  };
  return (
    <>
      <h1>Tu libro está listo</h1>
      <div className="stats">
        <span className="luz-tag luz-tag--gray">{pages.length} páginas</span>
        <span className="luz-tag luz-tag--gray">{pages.length - ocrCount} con texto del PDF</span>
        <span className="luz-tag luz-tag--gray">{ocrCount} leídas como imagen</span>
        <span className={'luz-tag ' + (doubtful.length ? 'luz-tag--yellow' : 'luz-tag--green')}>{doubtful.length} dudosas</span>
      </div>
      <p>
        {doubtful.length
          ? 'Algunas páginas escaneadas se han leído con dudas. Puedes revisarlas antes de descargar, o descargar ya y corregir después.'
          : 'No hay páginas dudosas. Ya puedes descargarlo.'}
      </p>
      <div className="o-actions">
        <button className="luz-btn luz-btn--primary luz-btn--lg" type="button" onClick={props.onDownload} disabled={!!props.busy}>
          {props.busy || 'Descargar EPUB'}
        </button>
        <button className="luz-btn luz-btn--secondary" type="button" onClick={props.onAnother}>
          Convertir otro PDF
        </button>
      </div>
      <h2>Páginas</h2>
      <label>
        <input type="checkbox" checked={onlyDoubtful} onChange={(e) => setOnlyDoubtful(e.target.checked)} /> Ver solo las páginas dudosas
      </label>
      <div className="luz-table-wrap">
        <table className="luz-table luz-table--compact">
          <thead>
            <tr>
              <th scope="col">Página</th>
              <th scope="col">Cómo se ha leído</th>
              <th scope="col">Comienzo del texto</th>
              <th scope="col">
                <span className="u-sr-only">Acción</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 400).map((r) => (
              <tr key={r.page}>
                <td>{r.page}</td>
                <td>{confidenceTag(r)}</td>
                <td dir="auto">{pageText(r).slice(0, 80) || '(sin texto)'}</td>
                <td>
                  <button className="luz-btn luz-btn--ghost luz-btn--sm" type="button" onClick={() => setOpen(r)}>
                    Revisar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > 400 && <p>Se muestran las 400 primeras. Marca “Ver solo las páginas dudosas” para ir a las que importan.</p>}
      {open && <PageDialog a={a} r={open} onClose={() => setOpen(null)} onChange={update} />}
    </>
  );
}

function PageDialog({ a, r, onClose, onChange }: { a: Analysis; r: PageResult; onClose: () => void; onChange: (r: PageResult) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [img, setImg] = useState('');
  const [text, setText] = useState(pageText(r));
  const [opts, setOpts] = useState<OcrSettings>(r.ocr ?? { langs: a.book.settings.langs, psm: a.book.settings.psm, preprocess: a.book.settings.preprocess });
  const [working, setWorking] = useState('');
  useEffect(() => {
    ref.current?.showModal();
    let url = '';
    previewImage(a, r.page).then((u) => setImg((url = u)));
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [a, r.page]);
  useEffect(() => setText(pageText(r)), [r]);
  const dir = a.book.settings.langs[0] === 'ara' ? 'rtl' : 'auto';
  return (
    <dialog className="luz-modal page-dialog" ref={ref} onClose={onClose} aria-labelledby="dlg-title">
      <div className="luz-modal__header">
        <h2 className="luz-modal__title" id="dlg-title">Página {r.page}</h2>
        <button className="luz-modal__close" type="button" aria-label="Cerrar" onClick={() => ref.current?.close()}>
          ×
        </button>
      </div>
      <div className="luz-modal__body o-stack">
        {r.reason && <p className="u-text-muted">Se leyó como imagen porque {r.reason}.</p>}
        <div className="page-dialog__grid">
          {img ? <img className="page-preview" src={img} alt={'Página ' + r.page + ' del PDF'} /> : <p>Cargando la página…</p>}
          <div className="luz-field">
            <label className="luz-field__label" htmlFor="page-text">Texto de la página</label>
            <textarea className="luz-input luz-input--textarea page-text" id="page-text" dir={dir} value={text} onChange={(e) => setText(e.target.value)} />
            <p className="luz-field__helper">Deja una línea en blanco entre párrafos.</p>
          </div>
        </div>
        <details>
          <summary>Volver a leer la página con otros ajustes</summary>
          <div className="o-stack">
            <div className="langs" role="group" aria-label="Idiomas">
              {LANGS.map((l) => (
                <label key={l.code}>
                  <input
                    type="checkbox"
                    checked={opts.langs.includes(l.code)}
                    onChange={(e) => setOpts({ ...opts, langs: e.target.checked ? [...opts.langs, l.code] : opts.langs.filter((x) => x !== l.code) })}
                  />
                  {l.name}
                </label>
              ))}
            </div>
            <select className="luz-select" aria-label="Organización de la página" value={opts.psm} onChange={(e) => setOpts({ ...opts, psm: e.target.value as OcrSettings['psm'] })}>
              <option value="3">Detectar sola</option>
              <option value="4">Una sola columna</option>
              <option value="6">Un único bloque</option>
            </select>
            <select className="luz-select" aria-label="Limpieza de la imagen" value={opts.preprocess} onChange={(e) => setOpts({ ...opts, preprocess: e.target.value as OcrSettings['preprocess'] })}>
              <option value="full">Limpieza completa</option>
              <option value="light">Limpieza suave</option>
              <option value="none">Sin limpieza</option>
            </select>
            <div>
              <button
                className="luz-btn luz-btn--secondary"
                type="button"
                disabled={!!working || !opts.langs.length}
                onClick={async () => {
                  setWorking('Leyendo la página…');
                  try {
                    onChange(await reprocess(a, r.page, opts));
                  } finally {
                    setWorking('');
                  }
                }}
              >
                {working || 'Volver a leer'}
              </button>
            </div>
          </div>
        </details>
      </div>
      <div className="luz-modal__footer">
        <button className="luz-btn luz-btn--ghost" type="button" onClick={() => ref.current?.close()}>
          Cerrar sin guardar
        </button>
        <button
          className="luz-btn luz-btn--primary"
          type="button"
          onClick={async () => {
            onChange(await saveEdited(r, text));
            ref.current?.close();
          }}
        >
          Guardar texto
        </button>
      </div>
    </dialog>
  );
}
