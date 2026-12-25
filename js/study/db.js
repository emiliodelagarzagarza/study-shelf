// What Folio keeps about studying a book: what of it is read and for how long, the cards made from it and the pictures on
// them. In a database of its own beside the library ('folio-study'), by the book's id: a book's own record is written
// whole by many hands (store.js: putBook), and none of this may be lost to such a save.
//
// stores
//   books  { id, v, deep, own[], done{}, due{}, recall{}, secs, days{}, per{}, dwell (Uint16Array), at }   one per book
//   cards  { id, book, page, made, day, front{ t, pic }, back{ t, pic }, box, sched{}, log[], off }        index 'book'
//   pics   { id: '<card>:f' or '<card>:b', card, blob, w, h }                                             index 'card'
//
// Nothing here throws. When the database cannot be opened or a write fails, what reads gives null, what writes gives
// false, one line goes to the console, and the app goes on with what it has in memory (study.js).
//
// The second half is plain sums over plain data, with no database in them: the shapes, what a changed page count does,
// reading time, which cards are asked, the turn of the day, and how all of it goes into a backup and is joined to what is
// here when one is brought back.
import { database } from '../idb.js';
import { dayOf, isDue, newSched, review, startRecall } from './schedule.js';

const over = database('folio-study', 1, (db) => {
  if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
  if (!db.objectStoreNames.contains('cards')) db.createObjectStore('cards', { keyPath: 'id' }).createIndex('book', 'book');
  if (!db.objectStoreNames.contains('pics')) db.createObjectStore('pics', { keyPath: 'id' }).createIndex('card', 'card');
});

/** One transaction over these stores. fn(t) asks for what it wants; done when all of it is. Should fn throw, or any
 *  part of it fail, nothing of it is kept and this is rejected. (alone: it puts a picture in, see js/idb.js) */
const tx = (names, mode, fn, alone = false) =>
  over(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(names, mode);
        t.oncomplete = () => resolve();
        t.onerror = (e) => reject(t.error || (e.target && e.target.error) || new Error('request failed'));
        t.onabort = () => reject(t.error || new Error('transaction aborted'));
        try {
          fn(t);
        } catch (err) {
          reject(err);
          try {
            t.abort();
          } catch {}
        }
      }),
    alone,
  );

/** What one request gives, read when its transaction is through. (No promise for the request itself: one that fails
 *  would be a rejection nobody hears.) */
async function read(names, ask) {
  let req;
  await tx(names, 'readonly', (t) => void (req = ask(t)));
  return req.result;
}

// (`commit`: written even if the app is closed the next moment. Never where a picture goes in, see js/store.js)
const commit = (t) => t.commit && t.commit();

/** A picture { bytes, type, w, h }, or { blob, bytes, w, h }, as it is stored. (Its Blob is made anew from its bytes, each time
 *  this is tried: one that has been in hand for a while may be lost by now, js/idb.js) */
const fileOf = (pic) => (pic.bytes ? new Blob([pic.bytes], { type: pic.type || (pic.blob && pic.blob.type) || 'image/png' }) : pic.blob);
const stored = (id, card, pic) => ({ id, card, blob: fileOf(pic), w: pic.w, h: pic.h });

const said = new Set();
/** Something went wrong: a line about it, once for each kind of thing. */
function warn(what, err) {
  if (said.has(what)) return;
  said.add(what);
  console.warn(`study: ${what}`, err);
}

// ------------------------------------------------------------------ the database
/** Every book's record, or null if they cannot be read. */
export async function allRecs() {
  try {
    return await read(['books'], (t) => t.objectStore('books').getAll());
  } catch (err) {
    warn('the records cannot be read', err);
    return null;
  }
}

/** Keep these records. → false if they could not be written. */
export async function putRecs(recs) {
  if (!recs.length) return true;
  try {
    await tx(['books'], 'readwrite', (t) => {
      const s = t.objectStore('books');
      for (const r of recs) s.put(r);
      commit(t);
    });
    return true;
  } catch (err) {
    warn('a record could not be written', err);
    return false;
  }
}

export const putRec = (rec) => putRecs([rec]);

/** Every card, without its pictures, or null if they cannot be read. */
export async function allCards() {
  try {
    return await read(['cards'], (t) => t.objectStore('cards').getAll());
  } catch (err) {
    warn('the cards cannot be read', err);
    return null;
  }
}

/** A card and its pictures, in one go. pics { f, b }: for each side a picture { blob, bytes, w, h } to keep, or null to take
 *  that side's away; a side that is not named stays as it is. → false if it could not be written (then none of it was). */
export async function putCard(card, pics = null) {
  const file = !!pics && !!(pics.f || pics.b);
  try {
    await tx(['cards', 'pics'], 'readwrite', (t) => {
      t.objectStore('cards').put(card);
      const p = t.objectStore('pics');
      for (const side of ['f', 'b']) {
        const pic = pics ? pics[side] : undefined;
        if (pic === undefined) continue;
        if (pic) p.put(stored(`${card.id}:${side}`, card.id, pic));
        else p.delete(`${card.id}:${side}`);
      }
      if (!file) commit(t);
    }, file);
    return true;
  } catch (err) {
    warn('a card could not be written', err);
    return false;
  }
}

/** A card is thrown away, and its pictures with it. */
export async function dropCard(id) {
  try {
    await tx(['cards', 'pics'], 'readwrite', (t) => {
      t.objectStore('cards').delete(id);
      const p = t.objectStore('pics');
      p.delete(`${id}:f`);
      p.delete(`${id}:b`);
      commit(t);
    });
    return true;
  } catch (err) {
    warn('a card could not be taken away', err);
    return false;
  }
}

/** A picture as it is stored; id: '<card>:f' or '<card>:b'. Rejected if it cannot be read. */
const picRec = (id) => read(['pics'], (t) => t.objectStore('pics').get(id));

/** The picture on one side of a card, { blob, bytes, w, h }, or null. side: 'f' (front) or 'b' (back). The Blob is a copy, for it
 *  may be written again on the card's other side: one that comes from the database itself WebKit then throws away with
 *  the record it was read from (js/store.js: copyOf). Like a book's file it is asked for again if it was lost (bytesOf there). */
export async function getPic(cardId, side) {
  try {
    for (let n = 1; ; n++) {
      const r = await picRec(`${cardId}:${side}`);
      if (!r || !r.blob) return null;
      try {
        const bytes = await r.blob.arrayBuffer();
        return { blob: new Blob([bytes], { type: r.blob.type }), bytes, w: r.w, h: r.h };
      } catch (err) {
        if (n === 3) throw err;
      }
    }
  } catch (err) {
    warn('a picture cannot be read', err);
    return null;
  }
}

/** A book is gone: its record, its cards and their pictures, all in one go. */
export async function dropBook(id) {
  try {
    await tx(['books', 'cards', 'pics'], 'readwrite', (t) => {
      t.objectStore('books').delete(id);
      const cards = t.objectStore('cards');
      const pics = t.objectStore('pics');
      const req = cards.index('book').getAllKeys(IDBKeyRange.only(id));
      req.onsuccess = () => {
        for (const k of req.result) {
          cards.delete(k);
          pics.delete(`${k}:f`);
          pics.delete(`${k}:b`);
        }
        commit(t);
      };
    });
    return true;
  } catch (err) {
    warn('what was kept about a book could not be taken away', err);
    return false;
  }
}

/** Everything there is, for a backup: { recs, cards, pics } (the pictures as they are kept, Blobs and all), or null. */
export async function allOut() {
  try {
    const reqs = {};
    await tx(['books', 'cards', 'pics'], 'readonly', (t) => {
      for (const [key, name] of [['recs', 'books'], ['cards', 'cards'], ['pics', 'pics']]) reqs[key] = t.objectStore(name).getAll();
    });
    return { recs: reqs.recs.result, cards: reqs.cards.result, pics: reqs.pics.result };
  } catch (err) {
    warn('nothing can be read for the backup', err);
    return null;
  }
}

/** What came back from a backup goes in, in one go: records and cards as they are, pictures as { id, card, bytes, type, w, h }. */
export async function allIn({ recs = [], cards = [], pics = [] }) {
  if (!recs.length && !cards.length && !pics.length) return true;
  try {
    await tx(['books', 'cards', 'pics'], 'readwrite', (t) => {
      for (const r of recs) t.objectStore('books').put(r);
      for (const c of cards) t.objectStore('cards').put(c);
      for (const p of pics) t.objectStore('pics').put(stored(p.id, p.card, p));
      if (!pics.length) commit(t);
    }, pics.length > 0);
    return true;
  } catch (err) {
    warn('what came back could not be written', err);
    return false;
  }
}

/** What a backup holds of all this, for the books with these ids: files as backup.js puts them into the ZIP (again: the
 *  file asked for once more, should it not be readable),
 *  [{ name, blob, title }]: study.json, and one for every picture on a card. Nothing kept: []; it cannot be read: null.
 *  live: study.js, for what stands there just now, written or not. out.short: what is missing all the same, in words. */
export async function studyOut(ids, live = null) {
  try {
    const kept = await allOut();
    if (!kept && !live) return null;
    const all = { pics: [], ...kept };
    if (live) {
      // (live: study.js, as it stands now, and with it what could not be written. live.kept is false where nothing could be
      // read when the app began: then it holds only what came since, and what can be read now goes with it)
      const was = (list, clean) => new Map((live.kept || !kept ? [] : list).map(clean).filter(Boolean).map((x) => [x.id, x]));
      const recs = was(all.recs, cleanRec);
      for (const r of live.recs.values()) recs.set(r.id, recs.has(r.id) ? mergeRec(r, recs.get(r.id), 0) : r);
      all.recs = [...recs.values()];
      all.cards = [...new Map([...was(all.cards, cleanCard), ...live.cards]).values()];
      for (const [card, its] of live.owed)
        for (const [side, pic] of Object.entries(its)) {
          const id = `${card}:${side}`;
          all.pics = all.pics.filter((p) => p.id !== id);
          if (pic) all.pics.push(stored(id, card, pic));
        }
    }
    const { json, files } = packStudy(all, ids);
    const short = kept ? '' : !live.kept ? 'your cards and study records' : json.cards.some((c) => c.front.pic || c.back.pic) ? 'the pictures on your cards' : '';
    if (!json.books.length && !json.cards.length) return short ? null : [];
    const out = [{ name: STUDY_FILE, blob: new Blob([JSON.stringify(json)], { type: 'application/json' }), title: '' }, ...files.map((f) => ({ ...f, title: '' }))];
    if (short) out.short = short;
    return out;
  } catch (err) {
    warn('the backup goes without what was studied', err);
    return null;
  }
}

// ------------------------------------------------------------------ shapes
export const SEEN = 20; // seconds a page has lain open before it counts as seen
export const PAGE_SECS = 150; // a page, while nothing is known of how you read
export const PACE_PAGES = 8; // seen pages a book needs before its own pace counts
export const SOON = 7; // days ahead that "read by" still counts as soon
export const IDLES = [2, 5, 10]; // minutes: the idle limits on offer
export const STUDY_FILE = 'study.json';

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
/** A whole number between lo and hi; what is no number is lo. */
const whole = (x, lo, hi) => (Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : lo);
/** { key: day }: only days a calendar has. */
const days = (x) => Object.fromEntries(Object.entries(numbers(x)).filter(([, d]) => Math.abs(d) < 1e6));
/** { key: number }, and nothing else in it. */
function numbers(x) {
  const out = {};
  if (isObj(x)) for (const [k, v] of Object.entries(x)) if (Number.isFinite(v)) out[k] = v;
  return out;
}
/** A place in a text: [block, letter]. */
const isWord = (a) => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite);
/** The pages of a part of your own as they were typed, before it was known what is printed on the pages: [first, last]. */
const isTyped = (a) => Array.isArray(a) && a.length === 2 && a.every((s) => typeof s === 'string' && s.length <= 40) && !!a[0].trim();
/** What was kept about a book goes along with its words into another setting of it (follow: textbook.js, followed). */
export const ownMoved = (o, follow) => {
  const [a, b] = [follow(o.from, 0, o.at && o.at[0], 0), follow(o.to, 1, o.at && o.at[1], 1)]; // (from the head of its first column to the foot of its last)
  const { typed: _, ...rest } = o; // (it goes with its words from here on, not by numbers)
  return { ...rest, from: Math.min(a.page, b.page), to: Math.max(a.page, b.page), at: [a.at, b.at] };
};
export function cardMoved(c, follow) {
  if (!c.page) return;
  const to = follow(c.page, c.box ? (c.box[1] + c.box[3]) / 2 : (c.v ?? 0.5), c.at, c.box ? (c.box[0] + c.box[2]) / 2 : c.u);
  c.page = to.page;
  c.at = to.at;
  c.box = null; // (the picture stays; where on its page it was taken is no longer so)
  delete c.v;
  delete c.u;
}
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

/** A new id: a letter for what it is (c: a card), then when it was made, then chance. */
export const newId = (letter) => letter + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** A book's record with nothing in it yet. */
export const newRec = (id) => ({ id, v: 1, deep: null, own: [], done: {}, due: {}, hand: {}, recall: {}, secs: 0, days: {}, per: {}, dwell: new Uint16Array(0), at: 0 });

/** A record as it should be, from whatever was kept or came in a backup (there the seconds of the pages are a plain list);
 *  null for what is none. Always a new object; a Uint16Array is taken as it is. */
export function cleanRec(x) {
  if (!isObj(x) || typeof x.id !== 'string' || !x.id) return null;
  const rec = newRec(x.id);
  rec.deep = Number.isInteger(x.deep) && x.deep >= 0 && x.deep <= 3 ? x.deep : null;
  for (const o of Array.isArray(x.own) ? x.own : []) {
    if (!isObj(o) || typeof o.k !== 'string' || !o.k.startsWith('own:') || rec.own.some((p) => p.k === o.k) || !Number.isFinite(o.from) || !Number.isFinite(o.to)) continue;
    const from = Math.max(1, Math.round(o.from));
    rec.own.push({ k: o.k, title: String(o.title ?? ''), from, to: Math.max(from, Math.round(o.to)), ...(Array.isArray(o.at) && o.at.length === 2 && o.at.every(isWord) && { at: o.at.map((a) => a.slice()) }), ...(isTyped(o.typed) && { typed: o.typed.slice() }) });
  }
  rec.done = days(x.done);
  rec.due = days(x.due);
  // (the days that were set by hand: 1. “Set the dates” leaves those alone. A record of version 1.0 does not say which they
  // are: 2, a part of your own, which may be an assignment whose day you had set. study.js, fit, decides on those)
  const hand = isObj(x.hand) ? x.hand : Object.fromEntries(rec.own.map((o) => [o.k, 2]));
  for (const k of Object.keys(rec.due)) if (hand[k] === 1 || hand[k] === 2) rec.hand[k] = hand[k];
  for (const [k, s] of Object.entries(isObj(x.recall) ? x.recall : {})) {
    if (!isObj(s) || !Number.isFinite(s.t0) || !Number.isInteger(s.step)) continue;
    const over = s.done === true;
    if (!over && !Number.isFinite(s.due)) continue;
    rec.recall[k] = { t0: s.t0, step: s.step, due: over ? null : s.due, done: over };
  }
  rec.days = numbers(x.days);
  rec.per = numbers(x.per);
  rec.secs = Number.isFinite(x.secs) ? x.secs : sum(rec.days);
  rec.dwell = x.dwell instanceof Uint16Array ? x.dwell : Uint16Array.from(Array.isArray(x.dwell) || ArrayBuffer.isView(x.dwell) ? x.dwell : [], (v) => whole(v, 0, 65535));
  rec.at = Number.isFinite(x.at) ? x.at : 0;
  return rec;
}

/** Is there nothing in it worth keeping? */
export const emptyRec = (r) => r.deep === null && !r.own.length && !r.secs && ![r.done, r.due, r.recall, r.days, r.per].some((o) => Object.keys(o).length);

/** A card as it should be, from whatever was kept or came in a backup; null for what is none. Always a new object. */
export function cleanCard(x) {
  if (!isObj(x) || typeof x.id !== 'string' || !x.id || typeof x.book !== 'string' || !x.book) return null;
  const made = Number.isFinite(x.made) ? x.made : 0;
  const side = (s) => ({ t: isObj(s) && typeof s.t === 'string' ? s.t : '', pic: isObj(s) && s.pic === true });
  const s = isObj(x.sched) ? x.sched : {};
  const n = (v) => (Number.isFinite(v) ? v : 0);
  return {
    id: x.id,
    book: x.book,
    page: Number.isFinite(x.page) ? Math.max(1, Math.round(x.page)) : null,
    made,
    day: Number.isFinite(x.day) ? x.day : dayOf(made),
    front: side(x.front),
    back: side(x.back),
    box: Array.isArray(x.box) && x.box.length === 4 && x.box.every(Number.isFinite) ? x.box.slice() : null,
    // (rated at least once, or never: nothing in between)
    sched: Number.isFinite(s.last) && Number.isFinite(s.due) ? { s: n(s.s), sf: n(s.sf), d: n(s.d), reps: Math.max(1, whole(s.reps, 1, 1e9)), lapses: whole(s.lapses, 0, 1e9), last: s.last, due: s.due } : newSched(),
    log: (Array.isArray(x.log) ? x.log : []).filter((l) => Array.isArray(l) && Number.isFinite(l[0]) && Number.isFinite(l[1])).map((l) => [l[0], l[1]]).slice(-40),
    off: x.off === true,
    ...(Number.isFinite(x.v) && { v: Math.min(1, Math.max(0, x.v)) }), // (made from words of the page: how far down it they stand, 0 … 1)
    ...(Number.isFinite(x.u) && { u: Math.min(1, Math.max(0, x.u)) }), // (… and how far across it)
    ...(isWord(x.at) && { at: x.at.slice() }), // (in a book made from a text that was set anew: the word it is at, see cardMoved)
  };
}

/** Neither words nor a picture on either side? */
export const blankCard = (c) => !c.front.t.trim() && !c.front.pic && !c.back.t.trim() && !c.back.pic;

/** The settings, from whatever was kept: { idle (minutes), recall }. */
export const cleanSet = (x) => ({ idle: isObj(x) && IDLES.includes(x.idle) ? x.idle : 5, recall: !(isObj(x) && x.recall === false) });

// ------------------------------------------------------------------ pages that changed
/** The seconds of each page, for a book of so many pages. The same array when it fits; an empty one filled with noughts;
 *  one of another length (a book set anew has other pages) spread over the new pages, so that as much of the book counts
 *  as seen as did before. */
export function fitDwell(dwell, pages) {
  const n = Math.max(0, pages | 0);
  if (dwell instanceof Uint16Array && dwell.length === n) return dwell;
  const out = new Uint16Array(n);
  const was = dwell ? dwell.length : 0;
  if (was) for (let j = 0; j < n; j++) out[j] = whole(dwell[Math.min(was - 1, Math.floor((j * was) / n))], 0, 65535);
  return out;
}

/** Pages from … to of a book that had `was` pages, in the same book with `now` pages: the same share of it. */
export function movedRange(from, to, was, now) {
  const a = whole(Math.floor(((from - 1) * now) / was) + 1, 1, now);
  return [a, whole(Math.ceil((to * now) / was), a, now)];
}

/** Make a record fit a book of so many pages: its seconds per page, and the page ranges of the parts added by hand.
 *  → true if anything in it changed. */
export function refit(rec, pages) {
  const n = Math.max(0, pages | 0);
  const was = rec.dwell.length;
  if (was === n && rec.dwell instanceof Uint16Array) return false;
  if (n)
    for (const o of rec.own) {
      if (was) [o.from, o.to] = movedRange(o.from, o.to, was, n);
      else {
        o.from = whole(o.from, 1, n);
        o.to = whole(o.to, o.from, n);
      }
    }
  rec.dwell = fitDwell(rec.dwell, n);
  return true;
}

// ------------------------------------------------------------------ reading time
/** How many pages have lain open long enough to count as seen. */
export function seenPages(dwell) {
  let n = 0;
  for (let i = 0; i < dwell.length; i++) if (dwell[i] >= SEEN) n++;
  return n;
}

/** Seconds read on one day, in all these records. */
export function secsOn(recs, day) {
  let n = 0;
  for (const r of recs) n += r.days[day] || 0;
  return n;
}

/** … and from day0 to day1, both counted. */
export function secsBetween(recs, day0, day1) {
  let n = 0;
  for (const r of recs) for (const [d, s] of Object.entries(r.days)) if (+d >= day0 && +d <= day1) n += s;
  return n;
}

/** Seconds a page of this book takes you: its own seconds by its seen pages, once enough of it is seen; before that,
 *  the same over all books that have enough; before that, a round guess. */
export function paceOf(recs, id) {
  let secs = 0;
  let seen = 0;
  let own = null;
  for (const r of recs) {
    const n = seenPages(r.dwell);
    if (n < PACE_PAGES || !(r.secs > 0)) continue;
    if (r.id === id) own = r.secs / n;
    secs += r.secs;
    seen += n;
  }
  return own ?? (seen ? secs / seen : PAGE_SECS);
}

// ------------------------------------------------------------------ cards
/** Is the card part of the day's review? One never rated joins from the day after it was made; one put aside never. */
export const inReview = (card, day) => !card.off && (card.sched.reps === 0 ? card.day < day : isDue(card.sched, day));

/** Does a grade given on `day` count? Only for a card that is new or due: anything else is practice. */
export const canRecord = (card, day) => card.sched.reps === 0 || isDue(card.sched, day);

/** The longest a card stays away, for schedule.js (review, preview): two weeks after its first grade, half a year after
 *  any other. The model would let a new card that was easy go for eight weeks, on the word of a single grade, and one
 *  that is well known for years: a course is over by then. */
export const longest = (sched) => ({ maxInterval: sched.reps === 0 ? 14 : 180 });

/** The card's schedule and log after grade g (1 again … 4 easy) on `day`: { sched, log }, or null where it does not count. */
export function graded(card, g, day) {
  if (![1, 2, 3, 4].includes(g) || !canRecord(card, day)) return null;
  return { sched: review(card.sched, g, day, longest(card.sched)), log: [...card.log, [day, g]].slice(-40) };
}

/** The cards a sitting is made of, before they are put in order: those of the books with these ids (a Set); for the day's
 *  review the ones inReview, for a drill every one; never one that is put aside. */
export const reviewPool = (cards, ids, day, drill = false) => cards.filter((c) => ids.has(c.book) && !c.off && (drill || inReview(c, day)));

// ------------------------------------------------------------------ parts: read by, and told back
/** The parts with a date that is past, or within a week of `day`, and not read: [{ row, day, late }], in the order of the
 *  rows. rows: plan.js's; done(i): is row i read? */
export function partsDueOf(rec, rows, done, day) {
  const out = [];
  rows.forEach((row, i) => {
    const due = rec.due[row.k];
    if (!Number.isFinite(due) || due > day + SOON || done(i)) return;
    out.push({ row, day: due, late: due < day });
  });
  return out;
}

/** The read parts that are to be told back from memory by `day`: [{ row, state }], in the order of the rows. */
export function recallsDueOf(rec, rows, done, day) {
  const out = [];
  rows.forEach((row, i) => {
    const state = rec.recall[row.k];
    if (state && isDue(state, day) && done(i)) out.push({ row, state });
  });
  return out;
}

/** A tick was put on part k, or taken off it: the recalls follow (rows and done(i) as they are after it). The part
 *  ticked by hand is asked for from two days on, if recall is wanted at all; one that is no longer read is not asked
 *  for any more. Changes rec.recall. */
export function followTick(rec, rows, done, k, on, day, wanted) {
  if (on) {
    if (wanted) rec.recall[k] = startRecall(day);
    else delete rec.recall[k];
    return;
  }
  rows.forEach((row, i) => {
    if (rec.recall[row.k] && !done(i)) delete rec.recall[row.k];
  });
}

/** What a tick taken away took with it is noted: the days and the recalls that were in `was` ({ done, recall }, as the
 *  record had them before) and are gone. Changes off ({ done, recall }). */
export function takeOff(rec, was, off) {
  for (const what of ['done', 'recall']) for (const k of Object.keys(was[what])) if (!(k in rec[what])) off[what][k] = was[what][k];
}

/** Part k was ticked (was: the record's done and recall before that; all[i]: is row i read now?). Whatever is read again
 *  by it, and is noted in off, has its day and its recall back. If all that the tick made read is of that kind, k gets
 *  no recall of its own beside those that came back, and no day where it had none. Changes rec. */
export function putBack(rec, rows, all, k, off, was) {
  const at = rows.find((r) => r.k === k);
  const own = { done: k in off.done, recall: k in off.recall };
  const news = rows.some((r) => r.k !== k && r.k in rec.done && !(r.k in was.done) && !(r.k in off.done)) || (!at.kids.length && !own.done);
  const others = { done: false, recall: false };
  rows.forEach((r, i) => {
    if (!all[i]) return;
    for (const what of ['done', 'recall']) {
      if (!(r.k in off[what])) continue;
      rec[what][r.k] = off[what][r.k];
      if (r.k !== k) others[what] = true;
    }
  });
  if (news) return;
  for (const what of ['done', 'recall']) if (others[what] && !own[what]) delete rec[what][k];
}

// ------------------------------------------------------------------ the day, questions, outlines
/** The instant the day of `ms` is over (schedule.js: dayOf turns then). */
export function nextTurn(ms = Date.now(), rollHour = 4) {
  const t = new Date(ms - rollHour * 3600000);
  return new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1).getTime() + rollHour * 3600000;
}

/** A sticky note that asks something and has not been answered. */
export const openAsk = (note) => !!(note && note.ask && !note.answered && note.t);

/** How many of them there are in these books. */
export const countAsks = (metas) => metas.reduce((n, m) => n + (m.notes || []).filter(openAsk).length, 0);

/** Two outlines with the same entries? (A book's record is read anew from the library now and then: the same list in
 *  another array.) */
export function sameOutline(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i].title !== b[i].title || a[i].page !== b[i].page || a[i].depth !== b[i].depth) return false;
  return true;
}

// ------------------------------------------------------------------ into a backup, and back
/** The name a card's picture has in a backup. */
export const picFile = (cardId, side, type) => `cards/${String(cardId).replace(/[^A-Za-z0-9_-]/g, '_')}-${side}.${type === 'image/jpeg' ? 'jpg' : type === 'image/webp' ? 'webp' : 'png'}`;

/** What of { recs, cards, pics } belongs to the books with these ids, as it goes into a backup: { json, files }.
 *  json is all of it but the pictures (the seconds of the pages as a plain list: JSON knows no typed arrays);
 *  files [{ name, blob }] are the pictures, each named in json.pics. */
export function packStudy({ recs, cards, pics }, ids) {
  const want = new Set(ids);
  const books = recs.filter((r) => r && want.has(r.id) && !emptyRec(r)).map((r) => ({ ...r, dwell: Array.from(r.dwell || []) }));
  const kept = cards.filter((c) => c && want.has(c.book));
  const mine = new Set(kept.map((c) => c.id));
  const files = [];
  const list = [];
  for (const p of pics) {
    if (!p || !p.blob || !mine.has(p.card)) continue;
    const name = picFile(p.card, String(p.id).endsWith(':b') ? 'b' : 'f', p.blob.type);
    files.push({ name, blob: p.blob, card: true, again: () => picRec(p.id).then((r) => r && r.blob) });
    list.push({ id: p.id, card: p.card, w: p.w, h: p.h, type: p.blob.type || 'image/png', file: name });
  }
  return { json: { v: 1, books, cards: kept, pics: list }, files };
}

/** study.json read back: { recs, cards, pics } with everything in it as it should be, or null if it is none. */
export function readStudy(text) {
  let x;
  try {
    x = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(x)) return null;
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    recs: list(x.books).map(cleanRec).filter(Boolean),
    cards: list(x.cards).map(cleanCard).filter(Boolean),
    pics: list(x.pics).filter((p) => isObj(p) && typeof p.id === 'string' && typeof p.card === 'string' && typeof p.file === 'string'),
  };
}

const copyRec = (r) => ({ ...r, own: r.own.map((o) => ({ ...o })), done: { ...r.done }, due: { ...r.due }, hand: { ...r.hand }, recall: Object.fromEntries(Object.entries(r.recall).map(([k, s]) => [k, { ...s }])), days: { ...r.days }, per: { ...r.per }, dwell: r.dwell.slice() });
/** Of two { key: number }, for each key the larger. */
function larger(a, b) {
  const out = { ...b };
  for (const [k, v] of Object.entries(a)) out[k] = k in out ? Math.max(v, out[k]) : v;
  return out;
}

/**
 * Another copy's record of a book joined to the one here, for the book as it is here (so many pages). Nothing is taken
 * away: a part ticked in either is ticked, on the earlier day; dates, the depth and parts added by hand are the ones
 * here, and the others' where there are none here; of a recall that is in both, the one gone on with later stays; of the
 * seconds the larger count, day by day, part by part and page by page, and the total is summed anew. → a new record;
 * neither of the two is changed.
 */
export function mergeRec(mine, theirs, pages) {
  const a = copyRec(mine);
  const b = copyRec(theirs);
  // (a book whose pages are not known: the longer of the two counts)
  const n = pages > 0 ? pages : Math.max(a.dwell.length, b.dwell.length);
  refit(a, n);
  refit(b, n);
  const out = newRec(a.id);
  out.deep = a.deep ?? b.deep;
  out.own = [...a.own, ...b.own.filter((o) => !a.own.some((p) => p.k === o.k))];
  out.done = { ...b.done };
  for (const [k, day] of Object.entries(a.done)) out.done[k] = k in out.done ? Math.min(day, out.done[k]) : day;
  out.due = { ...b.due, ...a.due };
  for (const k of Object.keys(out.due)) {
    const by = (k in a.due ? a : b).hand[k];
    if (by) out.hand[k] = by;
  }
  out.recall = { ...b.recall, ...a.recall };
  // (gone on with later there: that one. One ticked anew since begins anew, wherever that was)
  const later = (s, o) => s.t0 - o.t0 || s.done - o.done || s.step - o.step || (s.due || 0) - (o.due || 0);
  for (const [k, s] of Object.entries(b.recall)) if (later(s, out.recall[k]) > 0) out.recall[k] = s;
  out.days = larger(a.days, b.days);
  out.secs = Math.max(a.secs, b.secs, sum(out.days)); // (the oldest days are dropped: track.js, keptDays)
  out.per = larger(a.per, b.per);
  out.dwell = a.dwell.map((v, i) => Math.max(v, b.dwell[i] || 0));
  out.at = Math.max(a.at, b.at);
  return out;
}

/**
 * What a backup's study.json adds to what is here. here { recs, cards }: Maps by id, not changed. back: readStudy().
 * same: Map(the backup's id of a book → { id, pages } of that book here); books that are not in it are passed over.
 * has(file): is that picture in the backup? → { recs: records to keep now (new objects, joined to the ones here),
 * cards: cards that are not here yet (their book as it is called here), pics: [{ id, card, file, type, w, h }] to fetch }.
 * A card that is here already stays as it is here. A picture that is missing is left out, and a card with nothing on
 * either side then, too.
 */
export function mergeStudy(here, back, same, has = () => true) {
  const recs = new Map();
  for (const theirs of back.recs) {
    const to = same.get(theirs.id);
    if (!to) continue;
    const mine = recs.get(to.id) || here.recs.get(to.id) || newRec(to.id);
    // (set in another way there: its own parts are where their words are here)
    const moved = to.follow ? { own: theirs.own.map((o) => ownMoved(o, to.follow)), dwell: fitDwell(theirs.dwell, to.pages) } : null;
    recs.set(to.id, mergeRec(mine, { ...theirs, ...moved, id: to.id }, to.pages));
  }
  const byId = new Map(back.pics.map((p) => [p.id, p]));
  const cards = [];
  const pics = [];
  const taken = new Set();
  for (const c of back.cards) {
    const to = same.get(c.book);
    if (!to || taken.has(c.id)) continue;
    const live = here.cards.get(c.id);
    if (live) {
      // (it stays as it is here; only if it was rated later there, that counts)
      if ((c.sched.last ?? -1) > (live.sched.last ?? -1) || (c.sched.last === live.sched.last && c.sched.reps > live.sched.reps)) cards.push({ ...live, sched: c.sched, log: c.log }), taken.add(c.id);
      continue;
    }
    const card = { ...c, book: to.id, front: { ...c.front }, back: { ...c.back } };
    const its = [];
    for (const [side, key] of [['front', 'f'], ['back', 'b']]) {
      const p = byId.get(`${c.id}:${key}`);
      if (card[side].pic && p && has(p.file)) its.push({ id: p.id, card: c.id, file: p.file, type: p.type, w: p.w, h: p.h });
      else card[side].pic = false;
    }
    if (blankCard(card)) continue;
    if (to.follow) cardMoved(card, to.follow);
    taken.add(c.id);
    cards.push(card);
    pics.push(...its);
  }
  return { recs: [...recs.values()], cards, pics };
}

/** The kind of picture a backup says it holds, if it is one this app makes; else PNG. */
export const picType = (type) => (['image/png', 'image/jpeg', 'image/webp'].includes(type) ? type : 'image/png');
