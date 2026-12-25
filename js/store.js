// IndexedDB persistence. Everything stays on the device: PDF bytes, covers, reading position, annotations.
//
// stores
//   books  { id, title, author, pages, aspect, size, fileName, addedAt, openedAt, spread (leaves on the left), from, cut (leaves.js), bookmarks[], flagNames?, flagColors?, notes[]? (notes.js), look{}, outline?,
//            shelf?, shelfName? (one of your shelves), order? (your own order) }
//   files  { id, blob, src?, srcName?, map? } — the PDF; for a book made here (textbook.js) also the text or EPUB it was made
//            from, and where each line of it went
//   covers { id, blob }                 — JPEG of page 1, rendered once at import
//   marks  { key:"<id>|<page>", bookId, page, strokes[] }

import { database } from './idb.js';
import { drop } from './pagestore.js';
import { drop as dropText } from './textstore.js';

const over = database('folio-library', 1, (db) => {
  if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
  if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
  if (!db.objectStoreNames.contains('covers')) db.createObjectStore('covers', { keyPath: 'id' });
  if (!db.objectStoreNames.contains('marks')) {
    const s = db.createObjectStore('marks', { keyPath: 'key' });
    s.createIndex('bookId', 'bookId', { unique: false });
  }
});

/** (study) The library can be opened. Rejected if not: on a full disk, for the database has to write for that. */
export const reach = () => over(async () => true);

/** (alone: it puts a file in, see js/idb.js) */
function tx(storeNames, mode, fn, alone = false) {
  return over(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(storeNames, mode);
        let result;
        Promise.resolve(fn(t)).then((r) => (result = r), () => {}); // (what fails in it fails the whole, below)
        t.oncomplete = () => resolve(result);
        t.onerror = (e) => reject(t.error || (e.target && e.target.error)); // (study: why, which the transaction does not know yet)
        t.onabort = () => reject(t.error || new Error('transaction aborted'));
      }),
    alone,
  );
}

// (study: the books that were removed. What was still under way for one of them, its marks, its place, its text being set
// anew, is not written any more: it came back as a book, with or without a file)
const removed = new Set();

// (study: what could not be written, on a full disk say, is not forgotten: it is said, and tried again until it is written. Only
// for notes and marks was anything said before, and all of it was lost with the app unless it was changed once more)
const AGAIN = 15000;
const late = new Map(); // a book (its id) or the marks of a page (their key) → its last writing: { again(), failed, page, strokes }
let againT = 0;
let trying = false;
let waits = false; // something could not be written, and has been waiting since
let told = () => {};

/** f(ok): false: something could not be written; true: by now all of it is. */
export const onUnsaved = (f) => (told = f);
/** Does anything still wait? */
export const waiting = () => waits;
/** What is said beside it. */
export const NOT_YET = 'Is the disk full? Study Shelf keeps trying';

/** Something that waited was written, or is gone: is that all of it? */
function settled() {
  if (!waits || [...late.values()].some((x) => x.failed)) return;
  waits = false;
  told(true);
}

/** Do this writing; what: a Map of what it writes, as `late` keeps it. */
function kept(what, write) {
  const quiet = trying;
  for (const [key, x] of what) {
    x.failed = !!(late.has(key) && late.get(key).failed); // (what waits goes on waiting until it is written)
    late.set(key, x);
  }
  const mine = () => [...what].filter(([key, x]) => late.get(key) === x); // (else it was written once more meanwhile: that counts)
  return write().then(
    (r) => {
      for (const [key] of mine()) late.delete(key);
      settled();
      return r;
    },
    (err) => {
      const left = mine();
      for (const [, x] of left) x.failed = true;
      if (left.length) {
        waits = true;
        clearTimeout(againT);
        againT = setTimeout(again, AGAIN);
        if (!quiet) told(false);
      }
      throw err;
    },
  );
}

/** What could not be written is tried once more, now. */
export function again() {
  clearTimeout(againT);
  trying = true;
  for (const x of [...late.values()]) if (x.failed) x.again().catch(() => {});
  trying = false;
}

/** This book is gone, or was written whole: nothing of it waits any more. (marks: false: its marks may, they were left as they are) */
function forget(id, marks = true) {
  for (const key of [...late.keys()]) if (key === id || (marks && key.startsWith(`${id}|`))) late.delete(key);
  settled();
}

const reqP = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export async function persist() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch {}
  return false;
}

export function listBooks() {
  return tx(['books'], 'readonly', (t) => reqP(t.objectStore('books').getAll()));
}

// (`commit`: written even if the app is closed the next moment. Never where a file goes in. study: should the file be lost
// (js/idb.js), that has to be called off, and what is being committed cannot be)
const commit = (t) => t.commit && t.commit();

export function putBook(book) {
  if (removed.has(book.id)) return Promise.resolve();
  return kept(new Map([[book.id, { again: () => putBook(book) }]]), () =>
    tx(['books'], 'readwrite', (t) => {
      t.objectStore('books').put(book);
      commit(t);
    }),
  );
}

/** Save several books in one transaction. */
export function putBooks(all) {
  const books = all.filter((b) => !removed.has(b.id));
  if (!books.length) return Promise.resolve();
  return kept(new Map(books.map((b) => [b.id, { again: () => putBook(b) }])), () =>
    tx(['books'], 'readwrite', (t) => {
      const s = t.objectStore('books');
      for (const b of books) s.put(b);
    }),
  );
}

/** files(): { blob, cover (or null) }, for a book made here also { src, srcName, map }; asked for each time this is tried.
 *  (study: a Blob made earlier may be lost by then, see js/idb.js) */
export async function addBook(book, files) {
  removed.delete(book.id); // (brought back from a backup)
  return tx(['books', 'files', 'covers'], 'readwrite', (t) => {
    const { cover, ...file } = files();
    t.objectStore('books').put(book);
    t.objectStore('files').put({ id: book.id, ...file });
    if (cover) t.objectStore('covers').put({ id: book.id, blob: cover });
  }, true);
}

export function getFile(id) {
  return tx(['files'], 'readonly', (t) => reqP(t.objectStore('files').get(id))).then((r) => r && r.blob);
}

/** … with what it was made from, if it was made here. */
export function getMade(id) {
  return tx(['files'], 'readonly', (t) => reqP(t.objectStore('files').get(id)));
}

/**
 * The bytes of a book's PDF ('blob'), or of what it was made from ('src'); null: there is none. (A file that was read from a
 * database is lost should the browser's process that holds it end, see idb.js: asked for once more it is there again.) study
 */
export async function bytesOf(id, which = 'blob') {
  for (let n = 1; ; n++) {
    const kept = await getMade(id);
    if (!kept || !kept[which]) return null;
    try {
      return await kept[which].arrayBuffer();
    } catch (err) {
      if (n === 3) throw err;
    }
  }
}

/**
 * A copy of what was read from a database, to be written there again. (A Blob that is read is a file of the database's own.
 * Written again while the record it came from goes, WebKit throws that file away: the Blob can be read no more until the
 * app is started again, and written no more either.) study
 */
export const copyOf = async (blob) => new Blob([await blob.arrayBuffer()], { type: blob.type });

/** The same book, set anew: its PDF, its places and all its marks (Map(page → strokes), or null: as they are) at once.
 *  files(): { blob, src, srcName, map }, asked for each time this is tried. (study: as in addBook) → false: it was removed meanwhile */
export async function resetBook(book, files, marks = null) {
  drop(book.id);
  dropText(book.id);
  const keys = marks
    ? await tx(['marks'], 'readonly', (t) => reqP(t.objectStore('marks').index('bookId').getAllKeys(IDBKeyRange.only(book.id))))
    : [];
  let there = false;
  await tx(['books', 'files', 'marks'], 'readwrite', (t) => {
    there = !removed.has(book.id);
    if (!there) return;
    t.objectStore('books').put(book);
    t.objectStore('files').put({ id: book.id, ...files() });
    const m = t.objectStore('marks');
    for (const k of keys) m.delete(k);
    if (marks) for (const [page, strokes] of marks) if (strokes.length) m.put({ key: `${book.id}|${page}`, bookId: book.id, page, strokes });
  }, true);
  if (there) forget(book.id, !!marks);
  return there;
}

export function getCover(id) {
  return tx(['covers'], 'readonly', (t) => reqP(t.objectStore('covers').get(id))).then((r) => r && r.blob);
}

export async function deleteBook(id) {
  removed.add(id);
  try {
    drop(id);
    dropText(id);
    const keys = await tx(['marks'], 'readonly', (t) =>
      reqP(t.objectStore('marks').index('bookId').getAllKeys(IDBKeyRange.only(id))),
    );
    await tx(['books', 'files', 'covers', 'marks'], 'readwrite', (t) => {
      t.objectStore('books').delete(id);
      t.objectStore('files').delete(id);
      t.objectStore('covers').delete(id);
      const m = t.objectStore('marks');
      for (const k of keys) m.delete(k);
    });
    forget(id);
  } catch (err) {
    removed.delete(id); // (it is still there)
    throw err;
  }
}

export async function getMarks(bookId) {
  const rows = await tx(['marks'], 'readonly', (t) =>
    reqP(t.objectStore('marks').index('bookId').getAll(IDBKeyRange.only(bookId))),
  );
  const map = new Map();
  for (const r of rows) if (r.strokes && r.strokes.length) map.set(r.page, r.strokes);
  // (study: … and what is on its way there, or waits to be written)
  for (const [key, { page, strokes }] of late) {
    if (!key.startsWith(`${bookId}|`)) continue;
    if (strokes && strokes.length) map.set(page, strokes);
    else map.delete(page);
  }
  return map;
}

export function putMarks(bookId, page, strokes) {
  if (removed.has(bookId)) return Promise.resolve();
  const key = `${bookId}|${page}`;
  return kept(new Map([[key, { again: () => putMarks(bookId, page, strokes), page, strokes }]]), () =>
    tx(['marks'], 'readwrite', (t) => {
      const s = t.objectStore('marks');
      if (!strokes || !strokes.length) s.delete(key);
      else s.put({ key, bookId, page, strokes });
      commit(t);
    }),
  );
}

/** How many pages of each book carry marks: Map(bookId → count). Keys only, so it stays cheap. */
export async function countMarks() {
  const keys = await tx(['marks'], 'readonly', (t) => reqP(t.objectStore('marks').getAllKeys()));
  const out = new Map();
  for (const k of keys) {
    const id = String(k).split('|')[0];
    out.set(id, (out.get(id) || 0) + 1);
  }
  return out;
}

