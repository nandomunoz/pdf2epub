export type Lang = 'spa' | 'eng' | 'ara';
export type Dir = 'ltr' | 'rtl';

/** Bloque de contenido de una página, ya en orden de lectura. */
export interface Para {
  kind: 'p' | 'h' | 'running' | 'img';
  text: string;
  dir: Dir;
  /** Posición vertical superior relativa a la página (0 arriba, 1 abajo). */
  y: number;
  /** Altura de línea relativa a la altura de la página (para detectar títulos). */
  size?: number;
  /** Clave normalizada si está en el margen superior o inferior (posible cabecera o pie). */
  marginKey?: string;
  imgId?: string;
}

export interface PageImage {
  id: string;
  blob: Blob;
  mime: string;
}

export interface OcrSettings {
  langs: Lang[];
  psm: '3' | '4' | '6';
  preprocess: 'auto' | 'book' | 'gray' | 'full' | 'light' | 'none';
}

export interface ConvertSettings extends OcrSettings {
  title: string;
  author: string;
  forceOcr: boolean;
  workers: number;
}

export interface PageResult {
  bookId: string;
  page: number; // empieza en 1
  source: 'text' | 'ocr';
  /** 0-100; las páginas de texto valen 100. */
  confidence: number;
  paras: Para[];
  images: PageImage[];
  edited?: boolean;
  ocr?: OcrSettings;
  /** Por qué se usó OCR. */
  reason?: string;
  /** El OCR no pudo leerla: va en el libro como imagen de la página. */
  asImage?: boolean;
}

export interface OutlineEntry {
  title: string;
  page: number;
  depth: number;
}

export interface BookMeta {
  id: string;
  fileName: string;
  numPages: number;
  outline: OutlineEntry[];
  settings: ConvertSettings;
  updatedAt: number;
}

export type Block =
  | { kind: 'p' | 'h' | 'running'; text: string; dir: Dir; page: number }
  | { kind: 'img'; imgId: string; page: number }
  | { kind: 'pagebreak'; page: number };

export type TextBlock = Extract<Block, { text: string }>;

export interface Chapter {
  title: string;
  depth: number;
  blocks: Block[];
}
