import type { OcrSettings } from './types';

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { res: (d: ImageData) => void; rej: (e: Error) => void }>();
const cvUrl = () => new URL(import.meta.env.BASE_URL + 'vendor/opencv/opencv.js', location.href).href;

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('../workers/preprocess.worker.ts', import.meta.url));
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.error) p.rej(new Error(e.data.error));
      else p.res(e.data.img);
    };
  }
  return worker;
}

/** Prepara la imagen de una página para el OCR. Si OpenCV falla, devuelve la original. */
export async function preprocess(img: ImageData, mode: OcrSettings['preprocess']): Promise<ImageData> {
  if (mode === 'none') return img;
  if (mode === 'auto') mode = 'full';
  const copy = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
  const id = ++seq;
  try {
    return await new Promise<ImageData>((res, rej) => {
      pending.set(id, { res, rej });
      getWorker().postMessage({ id, img: copy, mode, cvUrl: cvUrl() }, [copy.data.buffer]);
    });
  } catch (err) {
    console.warn('Preprocesado no disponible, se usa la imagen original', err);
    return img;
  }
}
