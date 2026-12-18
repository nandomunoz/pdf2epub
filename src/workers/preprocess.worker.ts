/* Preprocesado de páginas escaneadas con OpenCV.js, fuera del hilo principal.
   "book" (la que usa el modo automático): enderezar, quitar ruido, CLAHE, ampliar la letra pequeña y Sauvola.
   "gray": lo mismo sin binarizar. "full" y "light": las limpiezas anteriores. */
const ctx = self as any;
let cvReady: Promise<any> | null = null;

function loadCv(url: string): Promise<any> {
  if (!cvReady) {
    cvReady = (async () => {
      ctx.importScripts(url);
      let cv = ctx.cv;
      if (cv && typeof cv.then === 'function') cv = await cv;
      if (!cv.Mat) await new Promise<void>((r) => (cv.onRuntimeInitialized = () => r()));
      return cv;
    })();
  }
  return cvReady;
}

function rowVariance(data: Uint8Array, cols: number, rows: number): number {
  let sum = 0;
  let sum2 = 0;
  for (let y = 0; y < rows; y++) {
    let s = 0;
    const off = y * cols;
    for (let x = 0; x < cols; x++) s += data[off + x];
    sum += s;
    sum2 += s * s;
  }
  const mean = sum / rows;
  return sum2 / rows - mean * mean;
}

/** Ángulo de inclinación (grados) por perfil de proyección horizontal. */
function estimateSkew(cv: any, gray: any): number {
  const scale = Math.min(1, 900 / gray.cols);
  const small = new cv.Mat();
  cv.resize(gray, small, new cv.Size(Math.round(gray.cols * scale), Math.round(gray.rows * scale)), 0, 0, cv.INTER_AREA);
  const bin = new cv.Mat();
  cv.threshold(small, bin, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);
  const center = new cv.Point(bin.cols / 2, bin.rows / 2);
  const rot = new cv.Mat();
  const score = (deg: number) => {
    const M = cv.getRotationMatrix2D(center, deg, 1);
    cv.warpAffine(bin, rot, M, new cv.Size(bin.cols, bin.rows), cv.INTER_NEAREST, cv.BORDER_CONSTANT, new cv.Scalar(0));
    M.delete();
    return rowVariance(rot.data, rot.cols, rot.rows);
  };
  let best = 0;
  let bestScore = score(0);
  for (let d = -5; d <= 5; d += 0.5) {
    if (d === 0) continue;
    const s = score(d);
    if (s > bestScore) [best, bestScore] = [d, s];
  }
  const coarse = best;
  for (let d = coarse - 0.4; d <= coarse + 0.41; d += 0.1) {
    const s = score(d);
    if (s > bestScore) [best, bestScore] = [d, s];
  }
  small.delete();
  bin.delete();
  rot.delete();
  return best;
}

/**
 * Métodos tomados de arabic-pdf2ebook (Blhota, Apache-2.0), preprocess/ops.py:
 * CLAHE, binarización de Sauvola, medida de la altura de línea y ampliación Lanczos de la letra pequeña.
 */
function claheOf(cv: any, gray: any) {
  try {
    const c = new cv.CLAHE(2.0, new cv.Size(8, 8));
    c.apply(gray, gray);
    c.delete();
  } catch {
    cv.normalize(gray, gray, 0, 255, cv.NORM_MINMAX);
  }
}

/** Sauvola con imágenes integrales: umbral = media · (1 + k · (desviación / 128 − 1)). */
function sauvola(cv: any, gray: any, window = 31, k = 0.2) {
  const W = gray.cols;
  const H = gray.rows;
  const g = gray.data as Uint8Array;
  const S = new Float64Array((W + 1) * (H + 1));
  const S2 = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    let row2 = 0;
    for (let x = 0; x < W; x++) {
      const v = g[y * W + x];
      row += v;
      row2 += v * v;
      const i = (y + 1) * (W + 1) + x + 1;
      S[i] = S[i - W - 1] + row;
      S2[i] = S2[i - W - 1] + row2;
    }
  }
  const r = window >> 1;
  const out = new cv.Mat(H, W, cv.CV_8UC1);
  const o = out.data as Uint8Array;
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(W, x + r + 1);
      const n = (y1 - y0) * (x1 - x0);
      const a = y1 * (W + 1) + x1, b = y0 * (W + 1) + x1, c = y1 * (W + 1) + x0, d = y0 * (W + 1) + x0;
      const mean = (S[a] - S[b] - S[c] + S[d]) / n;
      const sq = (S2[a] - S2[b] - S2[c] + S2[d]) / n;
      const std = Math.sqrt(Math.max(sq - mean * mean, 0));
      o[y * W + x] = g[y * W + x] > mean * (1 + k * (std / 128 - 1)) ? 255 : 0;
    }
  }
  return out;
}

/** Mediana de la altura de las líneas de texto, por la proyección horizontal de la tinta. */
function lineHeight(cv: any, gray: any): number {
  const bin = new cv.Mat();
  cv.threshold(gray, bin, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);
  const W = bin.cols;
  const d = bin.data as Uint8Array;
  const heights: number[] = [];
  let run = 0;
  for (let y = 0; y < bin.rows; y++) {
    let ink = 0;
    for (let x = 0; x < W; x++) if (d[y * W + x]) ink++;
    if (ink / W > 0.01) run++;
    else if (run) {
      heights.push(run);
      run = 0;
    }
  }
  if (run) heights.push(run);
  bin.delete();
  const hs = heights.filter((h) => h >= 4 && h <= 400).sort((a, b) => a - b);
  return hs.length ? hs[hs.length >> 1] : 0;
}

/** Endereza una imagen en grises (in situ si no hace falta) y la devuelve. */
function deskewed(cv: any, gray: any) {
  const angle = estimateSkew(cv, gray);
  if (Math.abs(angle) < 0.15) return gray;
  const M = cv.getRotationMatrix2D(new cv.Point(gray.cols / 2, gray.rows / 2), angle, 1);
  const rotated = new cv.Mat();
  cv.warpAffine(gray, rotated, M, new cv.Size(gray.cols, gray.rows), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255));
  M.delete();
  gray.delete();
  return rotated;
}

/** Amplía con Lanczos si la letra es pequeña: Tesseract lee mejor con líneas de unos 35 px o más. */
function upscaleSmall(cv: any, gray: any, target = 35) {
  const est = lineHeight(cv, gray);
  if (!est || est >= target * 0.8) return gray;
  const f = Math.min(2, target / est);
  if (f <= 1.05) return gray;
  const big = new cv.Mat();
  cv.resize(gray, big, new cv.Size(Math.round(gray.cols * f), Math.round(gray.rows * f)), 0, 0, cv.INTER_LANCZOS4);
  gray.delete();
  return big;
}

/** Libro: enderezar, quitar ruido, CLAHE, ampliar si hace falta y Sauvola. Gris: lo mismo sin binarizar. */
function processBook(cv: any, gray: any, binarize: boolean, target = 35) {
  cv.medianBlur(gray, gray, 3);
  let g = deskewed(cv, gray);
  claheOf(cv, g);
  g = upscaleSmall(cv, g, target);
  if (!binarize) return g;
  const win = Math.max(15, Math.min(61, (Math.round(lineHeight(cv, g) * 1.2) | 1) || 31));
  const bin = sauvola(cv, g, win, 0.2);
  g.delete();
  return bin;
}

function process(cv: any, img: ImageData, mode: 'full' | 'light' | 'book' | 'gray'): ImageData {
  const src = cv.matFromImageData(img);
  const gray = new cv.Mat();
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  src.delete();
  let out = gray;
  if (mode === 'book' || mode === 'gray') {
    out = processBook(cv, gray, mode === 'book');
  } else if (mode === 'light') {
    cv.normalize(gray, gray, 0, 255, cv.NORM_MINMAX);
  } else {
    cv.medianBlur(gray, gray, 3);
    const angle = estimateSkew(cv, gray);
    if (Math.abs(angle) >= 0.15) {
      const M = cv.getRotationMatrix2D(new cv.Point(gray.cols / 2, gray.rows / 2), angle, 1);
      const rotated = new cv.Mat();
      cv.warpAffine(gray, rotated, M, new cv.Size(gray.cols, gray.rows), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255));
      M.delete();
      gray.delete();
      out = rotated;
    }
    let block = Math.round(out.cols / 40) | 1;
    block = Math.max(15, Math.min(101, block));
    const bin = new cv.Mat();
    cv.adaptiveThreshold(out, bin, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, block, 12);
    out.delete();
    removeBorders(cv, bin);
    out = bin;
  }
  const rgba = new cv.Mat();
  cv.cvtColor(out, rgba, cv.COLOR_GRAY2RGBA);
  const result = new ImageData(new Uint8ClampedArray(rgba.data), rgba.cols, rgba.rows);
  rgba.delete();
  out.delete();
  return result;
}

/** Blanquea las manchas negras grandes que tocan el borde (sombras del escáner). */
function removeBorders(cv: any, bin: any) {
  const inv = new cv.Mat();
  cv.bitwise_not(bin, inv);
  const labels = new cv.Mat();
  const stats = new cv.Mat();
  const cents = new cv.Mat();
  const n = cv.connectedComponentsWithStats(inv, labels, stats, cents, 8, cv.CV_32S);
  const clear = new Set<number>();
  for (let i = 1; i < n; i++) {
    const x = stats.intAt(i, cv.CC_STAT_LEFT);
    const y = stats.intAt(i, cv.CC_STAT_TOP);
    const w = stats.intAt(i, cv.CC_STAT_WIDTH);
    const h = stats.intAt(i, cv.CC_STAT_HEIGHT);
    const touches = x <= 1 || y <= 1 || x + w >= bin.cols - 1 || y + h >= bin.rows - 1;
    if (touches && (w > bin.cols * 0.25 || h > bin.rows * 0.25)) clear.add(i);
  }
  if (clear.size) {
    const L = labels.data32S as Int32Array;
    const B = bin.data as Uint8Array;
    for (let k = 0; k < L.length; k++) if (L[k] && clear.has(L[k])) B[k] = 255;
  }
  inv.delete();
  labels.delete();
  stats.delete();
  cents.delete();
}

ctx.onmessage = async (e: MessageEvent) => {
  const { id, img, mode, cvUrl } = e.data;
  try {
    const cv = await loadCv(cvUrl);
    const out = process(cv, img, mode);
    ctx.postMessage({ id, img: out }, [out.data.buffer]);
  } catch (err) {
    ctx.postMessage({ id, error: String((err as Error)?.message || err) });
  }
};
