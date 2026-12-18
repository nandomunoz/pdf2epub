/* Preprocesado de páginas escaneadas con OpenCV.js, fuera del hilo principal.
   Escala de grises, enderezado, quitar ruido, binarización adaptativa y bordes negros. */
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

function process(cv: any, img: ImageData, mode: 'full' | 'light'): ImageData {
  const src = cv.matFromImageData(img);
  const gray = new cv.Mat();
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  src.delete();
  let out = gray;
  if (mode === 'light') {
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
