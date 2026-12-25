// Books made here: a text or an EPUB, set as a book by the typesetter (js/type, at work in worker.js) and from then on a PDF
// like any other. What it was made from is kept, so it can be set again in another way: your place, the bookmarks and what is
// highlighted go with the words, and what you wrote by hand with the line it stands beside.

import { hire } from './hire.js'; // study
import { lost } from './idb.js'; // study
import { fromOf, leavesOf, pagesAt, spreadOf, startOf } from './leaves.js';
import { openPdf, readOutline } from './pdfdoc.js';
import * as store from './store.js';
import { colOf, colsOf, followsWords, marksAhead, moveMarks } from './textmarks.js';
import * as prefs from './prefs.js'; // study

export const isText = (f) => /\.(?:epub|txt|text|md|markdown)$/i.test(f.name) || /^(?:application\/epub\+zip|text\/(?:plain|markdown))$/i.test(f.type);

// ------------------------------------------------------------------ the typesetter
let worker = null; // (study: a promise of it, see hire.js)
let count = 0;
let rest = 0;
const waiting = new Map();

function engage() {
  const mine = hire(new URL('./type/worker.js', import.meta.url));
  const over = (err) => {
    if (worker !== mine) return;
    for (const w of waiting.values()) w.reject(err);
    waiting.clear();
    quit();
  };
  mine.then((typesetter) => {
    typesetter.onmessage = async ({ data }) => {
      if (data.picture) {
        const got = await unpack(data.bytes, data.type).catch(() => null);
        typesetter.postMessage({ pictured: data.picture, got });
        return;
      }
      const w = waiting.get(data.id);
      if (!w) return;
      if (data.step != null) return w.step && w.step(data.step);
      waiting.delete(data.id);
      if (data.failed) w.reject(Object.assign(new Error(data.failed), data.name && { name: data.name }));
      else w.resolve(data.done);
      // (its typefaces take room: it goes home when there is nothing more to do)
      if (!waiting.size) rest = setTimeout(quit, 90000);
    };
    typesetter.onerror = (e) => over(new Error(e.message || 'the typesetter has stopped'));
  }, over);
  return mine;
}
function ask(msg, step = null) {
  clearTimeout(rest);
  if (!worker) worker = engage();
  const id = ++count;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject, step });
    // (it may not be wanted any more by the time it is there)
    worker.then((typesetter) => waiting.has(id) && typesetter.postMessage({ id, ...msg }), () => {});
  });
}
function quit() {
  if (worker) worker.then((typesetter) => typesetter.terminate(), () => {});
  worker = null;
}
/** What it is doing isn't wanted any more. */
export function abandon() {
  const err = new Error('abandoned');
  for (const w of waiting.values()) w.reject(err);
  waiting.clear();
  quit();
}

/**
 * Set a book: { pdf (bytes), pages, front, rtl, style, sheet, map, about, cover }. key: what it is kept by at the case;
 * file: { name, bytes } or () => that, when it has to be read (again).
 */
export async function typeset({ key, file, choice, only = 0, cover = false }, step = null) {
  const go = async () => {
    let done = await ask({ key, file: typeof file === 'function' ? null : file, choice, only, cover }, step);
    if (done.need) done = await ask({ key, file: await file(), choice, only, cover }, step);
    return done;
  };
  // (study: the pieces it packs are files of the browser's too, and may be lost under its hands: idb.js. Then once more)
  return go().catch((err) => {
    if (!lost(err)) throw err;
    return go();
  });
}

const LARGE = 1900; // px: as large as a picture on a page needs to be
/** A picture as the PDF takes it: { w, h, jpeg } or { w, h, grey | rgb }. */
async function unpack(bytes, type) {
  const c = await canvasOf(bytes, type, LARGE, 1400);
  const { width: w, height: h } = c;
  const px = c.getContext('2d').getImageData(0, 0, w, h).data;
  // drawings and signs stay sharp, photographs become a JPEG
  let grey = true;
  const seen = new Set();
  for (let i = 0; i < px.length; i += 4) {
    if (grey && Math.abs(px[i] - px[i + 1]) + Math.abs(px[i + 1] - px[i + 2]) > 12) grey = false;
    if (seen.size < 400 && i % 28 === 0) seen.add((px[i] >> 2) | ((px[i + 1] >> 2) << 6) | ((px[i + 2] >> 2) << 12));
  }
  if (seen.size >= 400 && !grey) {
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
    return { w, h, comps: 3, jpeg: new Uint8Array(await blob.arrayBuffer()) };
  }
  const n = grey ? 1 : 3;
  const out = new Uint8Array(w * h * n);
  for (let i = 0, o = 0; i < px.length; i += 4) for (let k = 0; k < n; k++) out[o++] = px[i + k];
  return grey ? { w, h, grey: out } : { w, h, rgb: out };
}

async function canvasOf(bytes, type, large, drawn = 0) {
  const url = URL.createObjectURL(new Blob([bytes], { type: type || 'image/jpeg' }));
  try {
    const im = new Image();
    im.src = url;
    await im.decode();
    const w = im.naturalWidth || 800;
    const h = im.naturalHeight || 600;
    let k = Math.min(1, large / Math.max(w, h));
    if (drawn && /svg/.test(type)) k = drawn / Math.max(w, h); // (a drawing has no size of its own)
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    const x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.imageSmoothingQuality = 'high';
    x.drawImage(im, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}
/** An EPUB's cover, as a canvas; null if it can't be shown, or if the browser won't let its pixels be read (as it does with a
 *  drawing that has a piece of a web page in it: then the board is stamped with the title). */
export const coverOf = async (made) => {
  if (!made.cover) return null;
  try {
    const c = await canvasOf(made.cover.bytes, made.cover.type, 1500, 1400);
    c.getContext('2d').getImageData(0, 0, 1, 1);
    return c;
  } catch {
    return null;
  }
};

// ------------------------------------------------------------------ how it is set
const KEY = 'folio.type.v1';
/** How new books are set: {} lets each have what suits it best. */
export function newChoice() {
  try {
    return JSON.parse(prefs.get(KEY) || '{}') || {};
  } catch {
    return {};
  }
}
export function keepChoice(choice) {
  prefs.set(KEY, choice && Object.keys(choice).length ? JSON.stringify(choice) : null);
}

/** Told apart by what is in it: the same file added twice is one book. */
export async function printOf(bytes) {
  if (crypto.subtle) return `t${[...new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')}:${bytes.byteLength}`;
  let h = 5381;
  for (const b of new Uint8Array(bytes)) h = (Math.imul(h, 33) ^ b) >>> 0;
  return `t${h.toString(16)}:${bytes.byteLength}`;
}

/** What a book's meta says about how it was made. */
export const saidOf = (made, choice, was = null) => ({
  ...(made.about || was),
  style: made.style,
  choice,
  front: made.front,
  ...(made.sheet ? { sheet: made.sheet } : { sheet: undefined }),
});

// ------------------------------------------------------------------ places in it
/** Where every line stands (worker.js: mapOf), and where a place in the text is now. */
export class Places {
  constructor(map, rtl) {
    this.map = map;
    this.rtl = rtl;
    this.pages = map.lines.length;
  }
  /** The place page n begins with: [block, letter]. */
  at(n) {
    const p = this.map.places;
    const i = Math.min(this.pages, Math.max(1, n)) - 1;
    return [p[2 * i], p[2 * i + 1]];
  }
  /** The page it is on: the last one that doesn't begin after it. */
  page([b, l]) {
    let best = 0;
    let top = null;
    for (let k = 0; k < this.pages; k++) {
      const n = this.rtl ? this.pages - k : k + 1;
      const [x, y] = this.at(n);
      if (x > b || (x === b && y > l)) continue;
      if (!top || x > top[0] || (x === top[0] && y > top[1])) {
        top = [x, y];
        best = n;
      }
    }
    return best || (this.rtl ? this.pages : 1);
  }
}

/**
 * The places and marks of a book set in one way, in the same book set in another. from: { meta, marks, blob, map };
 * to: { doc, map, rtl, pages } → { spread (null: not begun), bookmarks, flagNames, flagColors, at, marks (null: none), notes }
 */
export async function carry(from, to) {
  const { meta } = from;
  const lay = fromOf(meta);
  const was = new Places(from.map, !!meta.rtl);
  const now = new Places(to.map, to.rtl);
  // places are remembered by the word they were first at, so that trying one style after another doesn't wander off
  const { at = {} } = meta.text || {};
  const word = (s) => {
    if (at[s]) return at[s];
    const { left, right } = pagesAt(lay, meta.pages, s);
    const two = meta.rtl ? [right, left] : [left, right];
    const n = two.find((x) => x && (from.map.lines[x - 1] || []).length);
    return n ? was.at(n) : null; // (null: a blank page, or one before the text begins)
  };
  const kept = {};
  const go = (s) => {
    const w = word(s);
    if (!w) return Math.min(s, leavesOf(to.pages));
    const n = spreadOf(1, now.page(w));
    kept[n] = w;
    return n;
  };
  const spread = meta.spread != null && meta.spread !== startOf(meta) ? Math.min(go(meta.spread), leavesOf(to.pages)) : null;
  const flagNames = {};
  const flagColors = {};
  const flags = (meta.bookmarks || []).map((s) => {
    const n = go(s);
    if ((meta.flagColors || {})[s]) flagColors[n] = meta.flagColors[s];
    if ((meta.flagNames || {})[s]) flagNames[n] = meta.flagNames[s];
    return n;
  });
  let marks = null;
  let notes = (meta.notes || []).filter((n) => n.t);
  const marked = [...from.marks.values()].some((l) => l.length);
  if (marked || notes.length) {
    const before = await openPdf(await from.blob.arrayBuffer());
    try {
      const moved = await moveMarks(from.marks, notes, { doc: before, map: from.map, was }, { doc: to.doc, map: to.map, now });
      notes = moved.notes;
      if (marked) marks = moved.marks;
    } finally {
      before.destroy();
    }
  }
  return { spread, bookmarks: [...new Set(flags)].sort((a, b) => a - b), flagNames, flagColors, at: kept, marks, notes };
}

const bringAlong = (meta, marks, from, to) => carry({ meta, marks, ...from }, to);

/** Are two of them set alike, so that a page of one is that page of the other? */
export const setAlike = (a, b) => a.pages === b.pages && a.text.style === b.text.style && JSON.stringify(Object.entries(a.text.choice || {}).sort()) === JSON.stringify(Object.entries(b.text.choice || {}).sort());

/** study: what stood on a page, in the same book set in another way: (page, v and u: how far down and across it, 0 … 1) →
 *  the page it is on now. was, now: Places; W, H: how large the page was, in points. (study/study.js: bookReset) */
export const followed = (was, now, W, H) => (page, v = 0.5, at = null, u = null) => {
  const n = Math.min(was.pages, Math.max(1, page));
  const raw = was.map.lines[n - 1];
  const lines = [];
  for (let i = 0; !at && i < raw.length; i += 5) if (raw[i] >= 0) lines.push({ b: raw[i], at: [raw[i], raw[i + 1]], x0: raw[i + 2], x1: raw[i + 3], y: raw[i + 4] });
  const p = { cols: colsOf(lines) };
  // (on a page in columns the line in its own one, found as a note's is: textmarks.js, beside. was.rtl: the columns are upright)
  const aside = (l) => (u == null ? 0 : was.rtl ? Math.abs((l.x0 + l.x1) / 2 - u * W) : 3 * Math.max(0, colOf(p, l).x0 - u * W, u * W - colOf(p, l).x1));
  let best = null;
  for (const l of lines) {
    const away = aside(l) + (u != null && was.rtl ? Math.max(0, l.y - v * H) : Math.abs(l.y - v * H));
    if (!best || away < best.away) best = { away, at: l.at };
  }
  const word = at || (best ? best.at : was.at(n));
  if (word[0] < 0) {
    // (before the text begins, on its title page or among its contents, there is no word to go with: the same one of them)
    const from = (P, k) => (P.rtl ? P.pages - k : k + 1);
    let front = 1;
    while (front < now.pages && now.at(from(now, front))[0] < 0) front++;
    return { page: from(now, Math.min(was.rtl ? was.pages - n : n - 1, front - 1)), at: word };
  }
  return { page: now.page(word), at: word }; // (at: the word it was first at, so that trying one style after another doesn't wander off)
};

/** study: does the record of a book say another setting than its file has? (made: store.getMade) An older Folio left it so where the
 *  file was refused: it had changed the record, and brought the places and the marks along, before the file was written. */
export const ranAhead = (meta, made) => made.map.lines.length !== meta.pages || (meta.size > 0 && made.blob.size !== meta.size);
const sameChoice = (a, b) => JSON.stringify(a || {}) === JSON.stringify(b || {});

/** study: is the file of this text behind its record, and to be set as that says before anything is made of its pages? */
export async function behind(meta) {
  if (!meta.text) return false;
  const made = await store.getMade(meta.id);
  return !!(made && made.src && made.map) && ranAhead(meta, made);
}

// study: what a record says of the pages of its book. The rest of it, a title or a shelf, has nothing to do with how it is set.
const OF_PAGES = new Set(['pages', 'pageW', 'pageH', 'aspect', 'outline', 'rtl', 'spread', 'side', 'near', 'bookmarks', 'flagNames', 'flagColors', 'notes', 'nums', 'own', 'from', 'size', 'text']);

/** … then the file is set as the record says. Its places are right as they are; its marks as a rule (textmarks.js: marksAhead). */
async function caughtUp(meta, marks, from, to) {
  let all = null;
  if ([...marks.values()].some((l) => l.length)) {
    const before = await openPdf(await from.blob.arrayBuffer());
    try {
      all = await marksAhead(marks, { doc: before, map: from.map }, { doc: to.doc, map: to.map });
    } finally {
      before.destroy();
    }
  }
  return { spread: meta.spread, bookmarks: meta.bookmarks || [], flagNames: meta.flagNames || {}, flagColors: meta.flagColors || {}, notes: meta.notes || [], at: meta.text.at || {}, marks: all };
}

/** study: the same for a text in a backup: { pdf, map, marks } as its record says, or null if it cannot be set like that.
 *  src: what it was made from, { name, blob } */
export async function asSaid(meta, marks, { blob, map, src }) {
  if (!src || !src.blob) return null;
  const bytes = await src.blob.arrayBuffer();
  const made = await typeset({ key: meta.fingerprint, file: async () => ({ name: src.name, bytes: bytes.slice(0) }), choice: meta.text.choice || {} });
  if (made.pages !== meta.pages) return null;
  const doc = await openPdf(made.pdf.slice());
  try {
    const gone = await caughtUp(meta, marks, { blob, map }, { doc, map: made.map });
    return { pdf: new Blob([made.pdf], { type: 'application/pdf' }), map: made.map, marks: gone.marks || new Map() };
  } finally {
    doc.destroy();
  }
}

/**
 * Set a book anew. ready(): it is about to be changed (the book is to lie still from here on); it gives its meta, and its
 * marks as they are now if it is open. The meta is changed.
 */
export async function resetBook(meta, choice, { ready = null, step = null, moved = null } = {}) {
  let old = await store.getMade(meta.id);
  if (!old || !old.src) throw new Error('What this book was made from is missing');
  const first = ranAhead(meta, old) && !sameChoice(choice, meta.text.choice);
  if (first) {
    // (study: first as its record says: from there its places can be brought along)
    await resetBook(meta, meta.text.choice || {}, { ready });
    old = await store.getMade(meta.id);
  }
  const src = await store.bytesOf(meta.id, 'src'); // (study: its bytes. It is written again below, see store.js: copyOf)
  const made = await typeset({ key: meta.fingerprint, file: async () => ({ name: old.srcName, bytes: src.slice(0) }), choice }, step);
  let marks = null;
  if (ready) ({ meta, marks } = await ready());
  if (first || !marks) marks = await store.getMarks(meta.id); // (first: those on the open pages are where they were before that)
  const { at: _, ...said } = meta.text;
  const follow = followed(new Places(old.map, !!meta.rtl), new Places(made.map, !!made.rtl), meta.pageW || 1, meta.pageH || 1); // study
  const as = { ...meta }; // (study: the book as it will be. Should it not be written, all of it stays as it is, like its file)
  const had = { ...meta };
  // (study: this takes its time. What you change meanwhile, its title say, stays as you changed it)
  const since = () => {
    for (const k of new Set([...Object.keys(had), ...Object.keys(meta)])) {
      if (OF_PAGES.has(k) || meta[k] === had[k]) continue;
      if (k in meta) as[k] = meta[k];
      else delete as[k];
    }
  };
  // (study: the record went ahead of the file, and this is what it says (reader.js: mendText))
  const ahead = ranAhead(meta, old) && made.pages === meta.pages && sameChoice(choice, meta.text.choice);
  const was = { arrayBuffer: () => store.bytesOf(meta.id) }; // (study: the file as it is, read when it is needed: setting it took a while)
  let gone = null;
  let doc = null;
  try {
    doc = await openPdf(made.pdf.slice());
    gone = await (ahead ? caughtUp : bringAlong)(meta, marks, { blob: was, map: old.map }, { doc, map: made.map, rtl: made.rtl, pages: made.pages });
    const vp = (await doc.getPage(Math.min(doc.numPages, made.front + 1))).getViewport({ scale: 1 });
    as.pageW = vp.width;
    as.pageH = vp.height;
    as.aspect = vp.width / vp.height;
    as.outline = await readOutline(doc); // (study: all of it)
  } finally {
    if (doc) doc.destroy();
  }
  as.pages = made.pages;
  if (made.rtl) as.rtl = true;
  else delete as.rtl;
  as.spread = gone.spread ?? startOf(as);
  as.bookmarks = gone.bookmarks;
  if (Object.keys(gone.flagNames).length) as.flagNames = gone.flagNames;
  else delete as.flagNames;
  if (Object.keys(gone.flagColors).length) as.flagColors = gone.flagColors;
  else delete as.flagColors;
  if (gone.notes.length) as.notes = gone.notes;
  else delete as.notes;
  for (const k of ['side', 'near', 'nums', 'own', 'from']) delete as[k];
  as.size = made.pdf.byteLength;
  as.text = { ...saidOf(made, choice, said), at: gone.at };
  const files = () => ({ blob: new Blob([made.pdf], { type: 'application/pdf' }), src: new Blob([src], { type: old.src.type }), srcName: old.srcName, map: made.map });
  since();
  if (!(await store.resetBook(as, files, gone.marks))) return; // (study: it was removed meanwhile)
  since();
  for (const k of Object.keys(meta)) if (!(k in as)) delete meta[k];
  Object.assign(meta, as);
  if (moved && !ahead) moved(meta, follow); // study: the pages are other ones from here on
  // (study: once more, and as the last. Had it been saved while the file was being written, the record there would be the old one)
  await store.putBook(meta).catch(() => {});
}

/** Has anything been written in it by hand (what is highlighted along the lines goes with the words)? */
export async function writtenIn(id, marks = null) {
  for (const list of (marks || (await store.getMarks(id))).values()) if (list.some((s) => !followsWords(s))) return true;
  return false;
}
