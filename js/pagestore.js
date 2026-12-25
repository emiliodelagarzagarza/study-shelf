// Pages that take long to prepare (a scan's: unpacking one can take a second), kept as pictures once they are done, so
// that a book you know opens at once. In a store of its own: nothing here that couldn't be made again, so when anything
// goes wrong it just isn't there.

import { database } from './idb.js';
import { copyOf } from './store.js';

const LIMIT = 500e6; // all of them together (bytes): the ones longest unused go first

const over = database('folio-pages', 1, (db) => db.createObjectStore('pages', { keyPath: 'key' }).createIndex('at', 'at'));
const done = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
/** work(the store) in a transaction of its own; what it promises. (alone: it puts a picture in, see js/idb.js) */
const pages = (mode, work, alone = false) => over((db) => work(db.transaction('pages', mode).objectStore('pages')), alone);
const of = (book, page = '') => IDBKeyRange.bound(`${book}|${page}`, `${book}|${page}\uffff`);

// A key: book | page | how high | how its type was printed (press.js; NONE: there is no type on it). Those kept before that
// was done lack the last part.
// (study: of a text, whose type can be changed, there is one part more: the file it was made from, see textstore.js)
const NONE = '-';
const made = (file) => (file ? `|${file}` : '');

/** What there is of a book: Map(page → how many pixels high). press: how its type is printed now; older: those of old will do. */
export async function list(book, press = '', older = true, file = 0) {
  try {
    const keys = await pages('readonly', (s) => done(s.getAllKeys(of(book))));
    const good = keys.map((k) => k.split('|').slice(1)).filter(([, , p, f]) => (+f || 0) === file && (p === undefined ? older : p === NONE || p === press));
    return new Map(good.map(([n, h]) => [+n, +h]));
  } catch {
    return new Map();
  }
}

/** One page's picture: { blob, typed: there is type on it }, or null. */
export async function get(book, page, h, press = '', file = 0) {
  try {
    const rec = await pages('readonly', async (s) => {
      for (const end of file ? ['|' + NONE, '|' + press] : ['|' + NONE, '|' + press, '']) {
        const r = await done(s.get(`${book}|${page}|${h}${end}${made(file)}`));
        if (r) return r;
      }
      return null;
    });
    if (!rec) return null;
    if (Date.now() - rec.at > 864e5) {
      rec.blob = await copyOf(rec.blob); // (study: as it is, it could not be read any more once it is written again)
      pages('readwrite', (s) => done(s.put({ ...rec, at: Date.now() })), true).catch(() => {});
    }
    const how = rec.key.split('|')[3];
    return { blob: rec.blob, typed: how !== undefined && how !== NONE };
  } catch {
    return null;
  }
}

/** Keep a page's picture, instead of a smaller one there may be. */
export async function put(book, page, h, blob, press = null, file = 0) {
  try {
    await pages('readwrite', (s) => {
      s.delete(of(book, page + '|'));
      return done(s.put({ key: `${book}|${page}|${h}|${press === null ? NONE : press}${made(file)}`, at: Date.now(), size: blob.size, blob }));
    }, true);
    return true;
  } catch {
    return false;
  }
}

/** A book is gone, and its pages with it. */
export async function drop(book) {
  try {
    await pages('readwrite', (s) => done(s.delete(of(book))));
  } catch {}
}

/** Down to the limit again. */
export async function trim() {
  try {
    const all = await pages(
      'readonly',
      (s) =>
        new Promise((resolve, reject) => {
          const out = [];
          const req = s.index('at').openCursor(null, 'prev');
          req.onsuccess = () => {
            const c = req.result;
            if (!c) return resolve(out);
            out.push([c.primaryKey, c.value.size]);
            c.continue();
          };
          req.onerror = () => reject(req.error);
        }),
    );
    let sum = 0;
    const most = all.filter(([, size]) => (sum += size) > LIMIT);
    if (most.length) await pages('readwrite', (s) => Promise.all(most.map(([key]) => done(s.delete(key)))));
  } catch {}
}
