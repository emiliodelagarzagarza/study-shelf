// What a book's PDF had to be read for, kept so it needn't be again: its words (text.js) and small pictures of its pages
// (thumbs.js). In a store of its own: nothing here that couldn't be made again, so when anything goes wrong it just isn't
// there.

import { database } from './idb.js';

const VERSION = 2; // (of the way a page is read: text kept by another is read anew)

const over = database('folio-text', 1, (db) => {
  db.createObjectStore('text', { keyPath: 'id' });
  db.createObjectStore('thumbs', { keyPath: 'key' });
});
const done = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
/** What work(the store) asks for, in a transaction of its own. (alone: it puts a picture in, see js/idb.js) */
const ask = (name, mode, work, alone = false) => over((db) => done(work(db.transaction(name, mode).objectStore(name))), alone);
const of = (book) => IDBKeyRange.bound(`${book}|`, `${book}|\uffff`);

// (study) `file`: which file it was made from, by its size (reader.js: madeOf; 0: a PDF, which stays the one it is). The type of a
// text can be changed, and what was still being made of its old pages came in after the new ones: a page then showed the words
// it had before.

/** Every page's text, or null. */
export async function getText(id, file = 0) {
  try {
    const r = await ask('text', 'readonly', (s) => s.get(id));
    return r && r.v === VERSION && (r.file || 0) === file ? r.pages : null;
  } catch {
    return null;
  }
}

export async function putText(id, pages, file = 0) {
  try {
    await ask('text', 'readwrite', (s) => s.put({ id, v: VERSION, pages, ...(file && { file }) }));
  } catch {}
}

/** The small pictures there are of a book's pages: Map(page → Blob). */
export async function getThumbs(id, file = 0) {
  try {
    const all = await ask('thumbs', 'readonly', (s) => s.getAll(of(id)));
    return new Map(all.map((r) => [r.key.split('|'), r.blob]).filter(([[, , made]]) => (+made || 0) === file).map(([[, n], blob]) => [+n, blob]));
  } catch {
    return new Map();
  }
}

export async function putThumb(id, n, blob, file = 0) {
  try {
    await ask('thumbs', 'readwrite', (s) => s.put({ key: `${id}|${n}${file ? `|${file}` : ''}`, blob }), true);
  } catch {}
}

export async function drop(id) {
  try {
    await ask('text', 'readwrite', (s) => s.delete(id));
    await ask('thumbs', 'readwrite', (s) => s.delete(of(id)));
  } catch {}
}
