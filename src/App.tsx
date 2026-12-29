import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ConvertSettings, Lang, OcrSettings, PageResult } from './lib/types';
import {
  analyze, convert, makeEpub, pageText, previewImage, reprocess, saveEdited, terminatePool,
  type Analysis, type CoverChoice, type Progress, type Status,
} from './lib/convert';
import * as db from './lib/db';
import { hrefFor, lang, LANGS, t, type Key, type UiLang } from './i18n';
import { FAQ, type Faq, type Topic } from './faq';

type Step = 'pick' | 'analyzing' | 'ready' | 'converting' | 'review';

const BOOK_LANGS: { code: Lang; key: Key }[] = [
  { code: 'spa', key: 'lang.spa' },
  { code: 'eng', key: 'lang.eng' },
  { code: 'ara', key: 'lang.ara' },
];
const langName = (l: Lang) => t(BOOK_LANGS.find((x) => x.code === l)?.key ?? 'lang.spa');
const DOUBTFUL = 80;
const REPO = 'https://github.com/nandomunoz/pdf2epub';

function fmtTime(s: number): string {
  if (!isFinite(s) || s <= 0) return '';
  const m = Math.round(s / 60);
  if (m < 1) return t('time.less');
  if (m === 1) return t('time.one');
  if (m < 60) return t('time.mins', { n: m });
  return t('time.hours', { h: Math.floor(m / 60), m: m % 60 });
}

const reasonText = (r?: string) => {
  if (!r) return '';
  const k = ('reason.' + r) as Key;
  const s = t(k);
  return s === k ? r : s;
};

/** Icono de trazo, como los de On-Device AI */
function Icon({ d, className }: { d: string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  lock: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4',
  scan: 'M3 7V5a2 2 0 0 1 2-2h2 M17 3h2a2 2 0 0 1 2 2v2 M21 17v2a2 2 0 0 1-2 2h-2 M7 21H5a2 2 0 0 1-2-2v-2 M7 12h10',
  globe: 'M12 3a9 9 0 1 0 0.01 0z M3 12h18 M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9s1.3-6.4 3.8-9',
  resume: 'M3 12a9 9 0 1 0 3-6.7 M3 4v5h5 M12 7v5l3 2',
  keep: 'M4 4h16v16H4z M4 10h16 M10 10v10',
  check: 'M12 3a9 9 0 1 0 0.01 0z M8 12l3 3 5-6',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  search: 'M11 4a7 7 0 1 0 0.01 0z M20 20l-4-4',
  upload: 'M12 16V4 M7 9l5-5 5 5 M5 20h14',
};

// ---------------------------------------------------------------- cabecera

const MODES = ['light', 'dark', 'high-contrast'] as const;
type Mode = (typeof MODES)[number];
const MODE_KEY: Record<Mode, Key> = { light: 'theme.light', dark: 'theme.dark', 'high-contrast': 'theme.hc' };
const MODE_ICON: Record<Mode, ReactNode> = {
  light: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></>,
  dark: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  'high-contrast': <><circle cx="12" cy="12" r="9" /><path fill="currentColor" d="M12 3a9 9 0 0 1 0 18Z" /></>,
};

const storedMode = (): Mode | null => {
  try {
    const s = localStorage.getItem('luz-theme');
    return (MODES as readonly string[]).includes(s ?? '') ? (s as Mode) : null;
  } catch {
    return null;
  }
};
const systemMode = (): Mode =>
  matchMedia('(prefers-contrast: more)').matches ? 'high-contrast' : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

/** Un solo botón: clara → oscura → contraste alto. Guarda la elección como LUZ (clave luz-theme). */
function ThemeButton() {
  const [mode, setMode] = useState<Mode>(() => storedMode() ?? systemMode());
  const [auto, setAuto] = useState(() => !storedMode());
  const [said, setSaid] = useState('');
  useEffect(() => {
    document.documentElement.dataset.mode = mode;
  }, [mode]);
  useEffect(() => {
    if (!auto) return;
    const qs = [matchMedia('(prefers-color-scheme: dark)'), matchMedia('(prefers-contrast: more)')];
    const on = () => setMode(systemMode());
    qs.forEach((q) => q.addEventListener('change', on));
    return () => qs.forEach((q) => q.removeEventListener('change', on));
  }, [auto]);
  const name = t('theme.label') + ': ' + t(MODE_KEY[mode]) + (auto ? ' (' + t('theme.auto') + ')' : '');
  return (
    <>
      <button
        className="topbar__icon-btn"
        type="button"
        aria-label={name}
        title={name}
        onClick={() => {
          const next = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
          try {
            localStorage.setItem('luz-theme', next);
          } catch {
            /* sin almacenamiento */
          }
          setAuto(false);
          setMode(next);
          setSaid(t('theme.label') + ': ' + t(MODE_KEY[next]));
          setTimeout(() => setSaid(''), 3000);
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          {MODE_ICON[mode]}
        </svg>
      </button>
      <span className="u-sr-only" role="status">{said}</span>
    </>
  );
}

function LangSwitch() {
  return (
    <div className="lang-switch">
      <button className="topbar__icon-btn lang-switch__button" type="button" popoverTarget="lang-menu">
        <Icon d={ICONS.globe} />
        <span className="u-sr-only">{t('lang.label')}: {LANGS[lang].name}</span>
        <span className="lang-switch__code" aria-hidden="true">{lang.toUpperCase()}</span>
      </button>
      <nav className="lang-switch__menu" id="lang-menu" popover="auto" aria-labelledby="lang-menu-title">
        <p className="lang-switch__title" id="lang-menu-title">{t('lang.label')}</p>
        <ul>
          {(Object.keys(LANGS) as UiLang[]).map((code) => (
            <li key={code}>
              <a href={hrefFor(code)} hrefLang={code} lang={code} aria-current={code === lang ? 'true' : undefined}>
                {LANGS[code].name}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function Logo() {
  return (
    <a className="logo" href="./" dir="ltr">
      PDF <span aria-hidden="true">→</span> <span className="logo__mark">EPUB</span>
    </a>
  );
}

function Header() {
  return (
    <header className="topbar">
      <div className="topbar__inner">
        <Logo />
        <nav className="topbar__nav" aria-label={t('nav.main')}>
          <a href="#convertir">{t('nav.convert')}</a>
          <a href="#como-funciona">{t('nav.how')}</a>
          <a href="#ayuda">{t('nav.faq')}</a>
        </nav>
        <div className="topbar__tools">
          <LangSwitch />
          <ThemeButton />
        </div>
      </div>
    </header>
  );
}

// ---------------------------------------------------------------- pie

function Footer() {
  const made: [string, string, Key][] = [
    ['https://mozilla.github.io/pdf.js/', 'pdf.js', 'footer.pdfjs'],
    ['https://tesseract.projectnaptha.com/', 'Tesseract.js', 'footer.tesseract'],
    ['https://docs.opencv.org/4.x/d5/d10/tutorial_js_root.html', 'OpenCV.js', 'footer.opencv'],
    ['https://stuk.github.io/jszip/', 'JSZip', 'footer.jszip'],
    ['https://luzds.com/', 'LUZ', 'footer.luz'],
    ['https://react.dev/', 'React', 'footer.react'],
  ];
  return (
    <footer className="footer">
      <div className="footer__inner">
        <div className="footer__brand">
          <Logo />
          <p>{t('footer.tagline')}</p>
        </div>
        <nav className="footer__col" aria-labelledby="f-app">
          <h2 id="f-app">{t('footer.app')}</h2>
          <ul>
            <li><a href="#convertir">{t('nav.convert')}</a></li>
            <li><a href="#como-funciona">{t('nav.how')}</a></li>
            <li><a href="#ayuda">{t('faq.title')}</a></li>
            <li><a href={REPO}>{t('footer.code')}</a></li>
          </ul>
        </nav>
        <nav className="footer__col" aria-labelledby="f-made">
          <h2 id="f-made">{t('footer.made')}</h2>
          <ul>
            {made.map(([href, name, k]) => (
              <li key={name}>
                <a href={href} dir="ltr">{name}</a> <span className="footer__note">· {t(k)}</span>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <p className="footer__bottom">
        © {new Date().getFullYear()} <bdi><a title={t('footer.author')} href="https://nandomunoz.com/">Nando Muñoz</a></bdi> · <bdi><a href="https://luzds.com/">{t('footer.designed')}</a></bdi> · <bdi><a title={t('footer.license')} href={REPO + '/blob/main/LICENSE'}>MIT</a></bdi> · <bdi><a href={t('footer.privacyUrl')}>{t('footer.privacy')}</a></bdi>
      </p>
    </footer>
  );
}

// ---------------------------------------------------------------- cómo funciona

function How() {
  const items: [string, Key, Key][] = [
    [ICONS.lock, 'how.private.t', 'how.private.d'],
    [ICONS.scan, 'how.scans.t', 'how.scans.d'],
    [ICONS.globe, 'how.arabic.t', 'how.arabic.d'],
    [ICONS.resume, 'how.resume.t', 'how.resume.d'],
    [ICONS.keep, 'how.keep.t', 'how.keep.d'],
    [ICONS.check, 'how.valid.t', 'how.valid.d'],
  ];
  return (
    <section className="band" id="como-funciona" aria-labelledby="how-title">
      <div className="container">
        <h2 className="section-title" id="how-title">{t('how.title')}</h2>
        <p className="section-lead">{t('how.lead')}</p>
        <ul className="feature-grid">
          {items.map(([d, tk, dk]) => (
            <li className="feature" key={tk}>
              <span className="feature__icon"><Icon d={d} /></span>
              <h3>{t(tk)}</h3>
              <p>{t(dk)}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- FAQ

/** Para buscar: sin tildes ni signos del árabe, y con las alif unificadas. */
const fold = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[أإآ]/gu, 'ا').replace(/ى/gu, 'ي').replace(/ة/gu, 'ه').toLowerCase();

const TOPICS: Topic[] = ['start', 'privacy', 'scans', 'problems'];

function FaqSection() {
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState<Topic | 'all'>('all');
  const [open, setOpen] = useState<Faq | null>(null);
  const list = useMemo(() => {
    const words = fold(query).split(/\s+/u).filter(Boolean);
    return FAQ.filter((f) => topic === 'all' || f.topic === topic).filter((f) => {
      if (!words.length) return true;
      const e = f.text[lang];
      const hay = fold([e.q, e.a, ...(e.more ?? []), ...(e.steps ?? [])].join(' '));
      return words.every((w) => hay.includes(w));
    }).sort((a, b) => (query || topic !== 'all' ? 0 : Number(!!b.common) - Number(!!a.common)));
  }, [query, topic]);
  return (
    <section className="faq" id="ayuda" aria-labelledby="faq-title">
      <div className="container">
        <h2 className="section-title" id="faq-title">{t('faq.title')}</h2>
        <p className="section-lead">{t('faq.lead')}</p>
        <search className="faq__search">
          <label className="u-sr-only" htmlFor="faq-q">{t('faq.search')}</label>
          <Icon d={ICONS.search} className="faq__search-icon" />
          <input className="luz-input" id="faq-q" type="search" placeholder={t('faq.placeholder')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </search>
        <fieldset className="luz-choice faq__topics">
          <legend className="u-sr-only">{t('faq.topics')}</legend>
          {(['all', ...TOPICS] as const).map((tp) => (
            <label key={tp}>
              <input type="radio" name="faq-topic" checked={topic === tp} onChange={() => setTopic(tp)} />
              <span>{tp === 'all' ? t('faq.all') : t(('faq.topic.' + tp) as Key)}</span>
            </label>
          ))}
        </fieldset>
        <p className="u-sr-only" aria-live="polite">{list.length ? '' : t('faq.none')}</p>
        {list.length ? (
          <ul className="faq__grid">
            {list.map((f) => (
              <li key={f.id}>
                <article className="faq-card">
                  <span className="luz-tag luz-tag--blue">{t(('faq.topic.' + f.topic) as Key)}</span>
                  <h3>{f.text[lang].q}</h3>
                  <p>{f.text[lang].a}</p>
                  <button className="faq-card__more" type="button" onClick={() => setOpen(f)}>
                    {t('faq.read')} <Icon d={ICONS.arrow} className="flip-rtl" />
                    <span className="u-sr-only">: {f.text[lang].q}</span>
                  </button>
                </article>
              </li>
            ))}
          </ul>
        ) : (
          <p className="faq__none">{t('faq.none')}</p>
        )}
      </div>
      {open && <FaqDialog f={open} onClose={() => setOpen(null)} onOpen={setOpen} />}
    </section>
  );
}

function FaqDialog({ f, onClose, onOpen }: { f: Faq; onClose: () => void; onOpen: (f: Faq) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  const e = f.text[lang];
  const related = (f.related ?? []).map((id) => FAQ.find((x) => x.id === id)).filter(Boolean) as Faq[];
  return (
    <dialog className="luz-modal faq-dialog" ref={ref} onClose={onClose} aria-labelledby="faq-dlg-title">
      <div className="luz-modal__header">
        <button className="luz-modal__close" type="button" aria-label={t('dlg.close')} onClick={() => ref.current?.close()}>×</button>
        <h2 className="luz-modal__title" id="faq-dlg-title">{e.q}</h2>
      </div>
      <div className="luz-modal__body o-stack">
        <p className="faq-dialog__lead">{e.a}</p>
        {e.more?.map((p, i) => <p key={i}>{p}</p>)}
        {e.steps && (
          <ol className="faq-dialog__steps">
            {e.steps.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        )}
        {related.length > 0 && (
          <>
            <h3 className="faq-dialog__related">{t('faq.related')}</h3>
            <ul className="faq-dialog__links">
              {related.map((r) => (
                <li key={r.id}>
                  <button className="faq-card__more" type="button" onClick={() => onOpen(r)}>
                    {r.text[lang].q} <Icon d={ICONS.arrow} className="flip-rtl" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </dialog>
  );
}

// ---------------------------------------------------------------- app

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
  const STATUS: Record<Status, Key> = { open: 'status.open', sample: 'status.sample', ocrLang: 'status.ocrLang' };

  async function openFile(file: File) {
    setError('');
    if (!/pdf$/iu.test(file.type) && !/\.pdf$/iu.test(file.name)) {
      setError(t('err.notPdf'));
      return;
    }
    setStep('analyzing');
    try {
      const res = await analyze(file, (s) => setStatus(t(STATUS[s])));
      setA(res);
      setSettings(res.book.settings);
      setStep('ready');
    } catch (e) {
      console.error(e);
      setError(t('err.open'));
      setStep('pick');
    }
  }

  async function start() {
    if (!a || !settings) return;
    if (!settings.langs.length) {
      setError(t('err.noLang'));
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
      }, abort.current.signal, (s, pr) => setStatus(s.includes('load') ? t('conv.ocrDownload', { p: Math.round(pr * 100) }) : t('conv.ocrLoad')));
      if (abort.current.signal.aborted) {
        setStep('ready');
        setA({ ...a, done: (await db.donePages(a.book.id)).size });
      } else {
        await terminatePool();
        setPages(await db.getPages(a.book.id));
        setStep('review');
      }
    } catch (e) {
      console.error(e);
      setError(t('err.stopped', { d: String((e as Error)?.message || e) }));
      setStep('ready');
    } finally {
      lock?.release?.().catch?.(() => undefined);
    }
  }

  async function download() {
    if (!a) return;
    setBusy(t('review.building'));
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
      setError(t('err.epub', { d: String((e as Error)?.message || e) }));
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
      <a className="luz-skip-link" href="#main">{t('skip')}</a>
      <Header />
      <main id="main" tabIndex={-1}>
        <section className="hero" aria-labelledby="hero-title">
          <div className="container">
            <h1 id="hero-title">
              {t('hero.before')}<strong>{t('hero.accent')}</strong>{t('hero.after')}
            </h1>
            <p>{t('hero.lead')}</p>
          </div>
        </section>
        <section className="container tool-panel o-stack" id="convertir" aria-label={t('nav.convert')}>
          {error && (
            <div className="luz-alert luz-alert--error" role="alert">
              <div>
                <div className="luz-alert__title">{t('err.title')}</div>
                <div className="luz-alert__body">{error}</div>
              </div>
            </div>
          )}
          {step === 'pick' && <Pick onFile={openFile} />}
          {step === 'analyzing' && (
            <div className="o-stack" aria-live="polite">
              <h2>{t('prep.title')}</h2>
              <p>{status}</p>
              <progress className="luz-progress big-progress" aria-label={status} />
            </div>
          )}
          {step === 'ready' && a && settings && (
            <Ready a={a} s={settings} setS={setSettings} cover={cover} setCover={setCover} onStart={start} onRestart={restart} onCancel={reset} />
          )}
          {step === 'converting' && a && <Converting p={progress} eta={eta} status={status} onStop={() => abort.current?.abort()} />}
          {step === 'review' && a && <Review a={a} pages={pages} setPages={setPages} busy={busy} onDownload={download} onAnother={reset} />}
        </section>
        <How />
        <FaqSection />
      </main>
      <Footer />
    </>
  );
}

function Pick({ onFile }: { onFile: (f: File) => void }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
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
      <span className="drop__icon"><Icon d={ICONS.upload} /></span>
      <p>{t('pick.drop')}</p>
      <button className="luz-btn luz-btn--primary luz-btn--lg" type="button" onClick={() => input.current?.click()}>
        {t('pick.button')}
      </button>
      <p className="drop__note"><Icon d={ICONS.lock} /> {t('pick.note')}</p>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        className="u-sr-only"
        tabIndex={-1}
        aria-label={t('pick.button')}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
    </div>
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
      <h2 className="tool-panel__file" dir="auto">{a.book.fileName}</h2>
      <div className="luz-tool">
        <form
          className="luz-tool__settings o-stack"
          aria-labelledby="settings-title"
          onSubmit={(e) => {
            e.preventDefault();
            props.onStart();
          }}
        >
          <h3 id="settings-title">{t('ready.settings')}</h3>
          <div className="luz-field">
            <label className="luz-field__label" htmlFor="title">{t('ready.title')}</label>
            <input className="luz-input" id="title" dir="auto" value={s.title} onChange={(e) => set('title', e.target.value)} />
          </div>
          <div className="luz-field">
            <label className="luz-field__label" htmlFor="author">{t('ready.author')}</label>
            <input className="luz-input" id="author" dir="auto" value={s.author} onChange={(e) => set('author', e.target.value)} />
          </div>
          <fieldset>
            <legend>{t('ready.langs')}</legend>
            <div className="langs">
              {BOOK_LANGS.map((l) => (
                <label key={l.code}>
                  <input type="checkbox" checked={s.langs.includes(l.code)} onChange={(e) => toggleLang(l.code, e.target.checked)} />
                  {t(l.key)}
                </label>
              ))}
            </div>
            <p className="luz-field__helper">{t('ready.detected', { langs: a.detected.map(langName).join(t('and')) })}</p>
          </fieldset>
          <fieldset className="luz-choice">
            <legend>{t('ready.cover')}</legend>
            <label>
              <input type="radio" name="cover" checked={cover.kind === 'first'} onChange={() => setCover({ kind: 'first' })} />
              <span>{t('ready.coverFirst')}</span>
            </label>
            <label>
              <input type="radio" name="cover" checked={cover.kind === 'file'} onChange={() => document.getElementById('cover-file')?.click()} />
              <span>{t('ready.coverMine')}</span>
            </label>
            <label>
              <input type="radio" name="cover" checked={cover.kind === 'none'} onChange={() => setCover({ kind: 'none' })} />
              <span>{t('ready.coverNone')}</span>
            </label>
          </fieldset>
          <input
            id="cover-file"
            type="file"
            accept="image/jpeg,image/png"
            className="u-sr-only"
            tabIndex={-1}
            aria-label={t('ready.coverInput')}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setCover({ kind: 'file', file: f });
            }}
          />
          {coverUrl && <img className="cover-thumb" src={coverUrl} alt={t('ready.coverPreview')} />}
          <details>
            <summary>{t('ready.advanced')}</summary>
            <div className="o-stack">
              <label>
                <input type="checkbox" checked={s.forceOcr} onChange={(e) => set('forceOcr', e.target.checked)} /> {t('ready.forceOcr')}
              </label>
              <div className="luz-field">
                <label className="luz-field__label" htmlFor="psm">{t('ready.psm')}</label>
                <select className="luz-select" id="psm" value={s.psm} onChange={(e) => set('psm', e.target.value as OcrSettings['psm'])}>
                  <option value="3">{t('ready.psm3')}</option>
                  <option value="4">{t('ready.psm4')}</option>
                  <option value="6">{t('ready.psm6')}</option>
                </select>
              </div>
              <div className="luz-field">
                <label className="luz-field__label" htmlFor="pre">{t('ready.pre')}</label>
                <select className="luz-select" id="pre" value={s.preprocess} onChange={(e) => set('preprocess', e.target.value as OcrSettings['preprocess'])}>
                  <option value="auto">{t('ready.preAuto')}</option>
                  <option value="book">{t('ready.preBook')}</option>
                  <option value="full">{t('ready.preFull')}</option>
                  <option value="light">{t('ready.preLight')}</option>
                  <option value="none">{t('ready.preNone')}</option>
                </select>
              </div>
              <div className="luz-field">
                <label className="luz-field__label" htmlFor="workers">{t('ready.workers')}</label>
                <input className="luz-input" id="workers" type="number" min={1} max={8} value={s.workers} onChange={(e) => set('workers', Math.max(1, Math.min(8, Number(e.target.value) || 1)))} />
                <p className="luz-field__helper">{t('ready.workersHelp')}</p>
              </div>
            </div>
          </details>
          <button className="luz-btn luz-btn--primary luz-btn--lg luz-btn--block" type="submit">
            {a.done > 0 ? t('ready.continue') : t('ready.convert')}
          </button>
          <button className="luz-btn luz-btn--ghost" type="button" onClick={props.onCancel}>
            {t('ready.other')}
          </button>
        </form>
        <section className="luz-tool__result o-stack" aria-labelledby="summary-title">
          <h3 id="summary-title">{t('ready.summary')}</h3>
          <ul>
            <li>{t('ready.pages', { n: a.book.numPages })}</li>
            <li>{t('ready.sample', { total: sampleTotal, text: a.sample.text, ocr: a.sample.ocr })}</li>
            <li>{a.book.outline.length ? t('ready.outlineYes') : t('ready.outlineNo')}</li>
          </ul>
          {a.sample.ocr > 0 && (
            <div className="luz-alert luz-alert--info">
              <div>
                <div className="luz-alert__title">{t('ready.slowTitle')}</div>
                <div className="luz-alert__body">{t('ready.slowBody')}</div>
              </div>
            </div>
          )}
          {a.done > 0 && (
            <div className="luz-alert luz-alert--success">
              <div>
                <div className="luz-alert__title">{t('ready.resumeTitle', { done: a.done, total: a.book.numPages })}</div>
                <div className="luz-alert__body">{t('ready.resumeBody')}</div>
                <button className="luz-btn luz-btn--ghost luz-btn--sm" type="button" onClick={props.onRestart}>
                  {t('ready.restart')}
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
    !p ? t('conv.starting')
    : p.phase === 'text' ? t('conv.text')
    : p.phase === 'ocr-load' ? status || t('conv.ocrLoad')
    : t('conv.ocr', { done: p.ocrDone, total: p.ocrTotal });
  return (
    <div className="o-stack">
      <h2>{t('conv.title')}</h2>
      <p aria-live="polite">{label}</p>
      <progress className="luz-progress big-progress" value={p?.done ?? 0} max={p?.total ?? 1} aria-label={t('conv.progress')}>
        {p ? Math.round((p.done / p.total) * 100) + ' %' : ''}
      </progress>
      <p>
        {p ? t('conv.count', { done: p.done, total: p.total }) : ''}
        {eta ? t('conv.eta', { t: eta }) : ''}
      </p>
      <div className="luz-alert luz-alert--info">
        <div>
          <div className="luz-alert__title">{t('conv.pauseTitle')}</div>
          <div className="luz-alert__body">{t('conv.pauseBody')}</div>
        </div>
      </div>
      <div>
        <button className="luz-btn luz-btn--secondary" type="button" onClick={onStop}>
          {t('conv.pause')}
        </button>
      </div>
    </div>
  );
}

function confidenceTag(r: PageResult) {
  if (r.source === 'text') return <span className="luz-tag luz-tag--gray">{t('tag.text')}</span>;
  if (r.edited) return <span className="luz-tag luz-tag--blue">{t('tag.edited')}</span>;
  if (r.asImage) return <span className="luz-tag luz-tag--red">{t('tag.image', { n: r.confidence })}</span>;
  if (r.confidence >= DOUBTFUL) return <span className="luz-tag luz-tag--green">{t('tag.good', { n: r.confidence })}</span>;
  if (r.confidence >= 60) return <span className="luz-tag luz-tag--yellow">{t('tag.doubt', { n: r.confidence })}</span>;
  return <span className="luz-tag luz-tag--red">{t('tag.bad', { n: r.confidence })}</span>;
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
      <h2>{t('review.title')}</h2>
      <div className="stats">
        <span className="luz-tag luz-tag--gray">{t('review.tagPages', { n: pages.length })}</span>
        <span className="luz-tag luz-tag--gray">{t('review.tagText', { n: pages.length - ocrCount })}</span>
        <span className="luz-tag luz-tag--gray">{t('review.tagOcr', { n: ocrCount })}</span>
        <span className={'luz-tag ' + (doubtful.length ? 'luz-tag--yellow' : 'luz-tag--green')}>{t('review.tagDoubt', { n: doubtful.length })}</span>
      </div>
      <p>{doubtful.length ? t('review.doubtYes') : t('review.doubtNo')}</p>
      <div className="o-actions">
        <button className="luz-btn luz-btn--primary luz-btn--lg" type="button" onClick={props.onDownload} disabled={!!props.busy}>
          {props.busy || t('review.download')}
        </button>
        <button className="luz-btn luz-btn--secondary" type="button" onClick={props.onAnother}>
          {t('review.another')}
        </button>
      </div>
      <h3>{t('review.pages')}</h3>
      <label>
        <input type="checkbox" checked={onlyDoubtful} onChange={(e) => setOnlyDoubtful(e.target.checked)} /> {t('review.onlyDoubt')}
      </label>
      <div className="luz-table-wrap">
        <table className="luz-table luz-table--compact">
          <thead>
            <tr>
              <th scope="col">{t('review.colPage')}</th>
              <th scope="col">{t('review.colHow')}</th>
              <th scope="col">{t('review.colStart')}</th>
              <th scope="col"><span className="u-sr-only">{t('review.colAction')}</span></th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 400).map((r) => (
              <tr key={r.page}>
                <td>{r.page}</td>
                <td>{confidenceTag(r)}</td>
                <td dir="auto">{pageText(r).slice(0, 80) || t('review.noText')}</td>
                <td>
                  <button className="luz-btn luz-btn--ghost luz-btn--sm" type="button" onClick={() => setOpen(r)}>
                    {t('review.check')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > 400 && <p>{t('review.more')}</p>}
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
    if (!ref.current?.open) ref.current?.showModal();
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
        <button className="luz-modal__close" type="button" aria-label={t('dlg.close')} onClick={() => ref.current?.close()}>×</button>
        <h2 className="luz-modal__title" id="dlg-title">{t('dlg.page', { n: r.page })}</h2>
      </div>
      <div className="luz-modal__body o-stack">
        {r.reason && <p className="u-text-muted">{t('dlg.why', { r: reasonText(r.reason) })}</p>}
        <div className="page-dialog__grid">
          {img ? <img className="page-preview" src={img} alt={t('dlg.img', { n: r.page })} /> : <p>{t('dlg.loading')}</p>}
          <div className="luz-field">
            <label className="luz-field__label" htmlFor="page-text">{t('dlg.text')}</label>
            <textarea className="luz-input luz-input--textarea page-text" id="page-text" dir={dir} value={text} onChange={(e) => setText(e.target.value)} />
            <p className="luz-field__helper">{t('dlg.textHelp')}</p>
          </div>
        </div>
        <details>
          <summary>{t('dlg.reread')}</summary>
          <div className="o-stack">
            <div className="langs" role="group" aria-label={t('dlg.langs')}>
              {BOOK_LANGS.map((l) => (
                <label key={l.code}>
                  <input
                    type="checkbox"
                    checked={opts.langs.includes(l.code)}
                    onChange={(e) => setOpts({ ...opts, langs: e.target.checked ? [...opts.langs, l.code] : opts.langs.filter((x) => x !== l.code) })}
                  />
                  {t(l.key)}
                </label>
              ))}
            </div>
            <select className="luz-select" aria-label={t('dlg.psm')} value={opts.psm} onChange={(e) => setOpts({ ...opts, psm: e.target.value as OcrSettings['psm'] })}>
              <option value="3">{t('dlg.psm3')}</option>
              <option value="4">{t('dlg.psm4')}</option>
              <option value="6">{t('dlg.psm6')}</option>
            </select>
            <select className="luz-select" aria-label={t('dlg.pre')} value={opts.preprocess} onChange={(e) => setOpts({ ...opts, preprocess: e.target.value as OcrSettings['preprocess'] })}>
              <option value="auto">{t('dlg.preAuto')}</option>
              <option value="book">{t('dlg.preBook')}</option>
              <option value="full">{t('dlg.preFull')}</option>
              <option value="light">{t('dlg.preLight')}</option>
              <option value="none">{t('dlg.preNone')}</option>
            </select>
            <div>
              <button
                className="luz-btn luz-btn--secondary"
                type="button"
                disabled={!!working || !opts.langs.length}
                onClick={async () => {
                  setWorking(t('dlg.reading'));
                  try {
                    onChange(await reprocess(a, r.page, opts));
                  } finally {
                    setWorking('');
                  }
                }}
              >
                {working || t('dlg.rereadBtn')}
              </button>
            </div>
          </div>
        </details>
      </div>
      <div className="luz-modal__footer">
        <button className="luz-btn luz-btn--ghost" type="button" onClick={() => ref.current?.close()}>
          {t('dlg.closeNoSave')}
        </button>
        <button
          className="luz-btn luz-btn--primary"
          type="button"
          onClick={async () => {
            onChange(await saveEdited(r, text));
            ref.current?.close();
          }}
        >
          {t('dlg.save')}
        </button>
      </div>
    </dialog>
  );
}
