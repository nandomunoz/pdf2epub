import { openDB } from 'idb';
import type { BookMeta, PageResult } from './types';

const dbp = openDB('pdf2epub', 1, {
  upgrade(db) {
    db.createObjectStore('books', { keyPath: 'id' });
    const pages = db.createObjectStore('pages', { keyPath: ['bookId', 'page'] });
    pages.createIndex('bookId', 'bookId');
  },
});

export async function getBook(id: string): Promise<BookMeta | undefined> {
  return (await dbp).get('books', id);
}

export async function putBook(b: BookMeta) {
  await (await dbp).put('books', { ...b, updatedAt: Date.now() });
}

export async function putPage(p: PageResult) {
  await (await dbp).put('pages', p);
}

export async function getPage(bookId: string, page: number): Promise<PageResult | undefined> {
  return (await dbp).get('pages', [bookId, page]);
}

export async function getPages(bookId: string): Promise<PageResult[]> {
  const all: PageResult[] = await (await dbp).getAllFromIndex('pages', 'bookId', bookId);
  return all.sort((a, b) => a.page - b.page);
}

export async function donePages(bookId: string): Promise<Set<number>> {
  const keys = (await (await dbp).getAllKeysFromIndex('pages', 'bookId', bookId)) as unknown as [string, number][];
  return new Set(keys.map((k) => k[1]));
}

/** Borra el progreso guardado de un libro. */
export async function deleteBook(bookId: string) {
  const db = await dbp;
  const tx = db.transaction(['books', 'pages'], 'readwrite');
  await tx.objectStore('books').delete(bookId);
  let cur = await tx.objectStore('pages').index('bookId').openCursor(bookId);
  while (cur) {
    await cur.delete();
    cur = await cur.continue();
  }
  await tx.done;
}
