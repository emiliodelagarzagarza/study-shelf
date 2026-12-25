// Studying, as the app knows it: for every book a record of what is read, when it is to be read by, what is to be told
// back from memory and how long you have sat over it; and the cards made from the books. All of it is held here in memory
// and every change goes through here: the rest of the app asks app.study and is told through ui.onStudy when something
// changed. Kept in a database of its own (db.js), by the book's id.
//
// What the library knows of a book (its "meta") is never kept here: the library hands out new ones whenever it is read
// anew (main.js: loadLibrary), so a meta is only looked at while a method runs, for its id, outline, pages, rtl and shelf.
import { dayOf, isDue, LADDER, recallResult, startRecall } from './schedule.js';
import * as db from './db.js';
import { above, doneAll, isDone, leftIn, listOf, namesKnown, placeOf, rowsOf, spreadDates, tick, typedRange, under, untick } from './plan.js';
import { queueOf } from './cards.js';
import { Tracker } from './track.js';
import { Numbers } from '../text.js';
import * as prefs from '../prefs.js';

const KEY = 'folio.study.v1';
const WAIT = 400; // ms a changed record may wait before it is written
const AGAIN = 30000; // ms: how soon what could not be written is tried again, if nothing is written before
const LOOK = 10 * 60000; // ms: the longest the turn of the day is waited for in one go (a sleeping Mac stops the clock)
/** What is said if the records could not be read when Folio started: nothing new can go into them then. */
export const UNREAD = 'Your cards and study records could not be opened, so nothing new is kept in them. Quit Study Shelf and open it again';

/** What plan.js gave back, if it is a map of days ({ key: day }); a function that changed the record itself gives none. */
const daysFrom = (got, rec) => (got && got !== rec && typeof got === 'object' && !Array.isArray(got) && Object.values(got).every(Number.isFinite) ? got : null);

export class Study {
  constructor(app) {
    this.app = app;
    this.set = db.cleanSet(null); // { idle, recall }: read below, changed through setting()
    try {
      this.set = db.cleanSet(JSON.parse(prefs.get(KEY)));
    } catch {}
    this.loaded = false; // true once init() is through; until then every answer is an empty one and nothing is changed
    this.kept = false; // true: the database was read at the start, and what changes goes into it
    this.stuck = false; // true: the last write failed (no room, most likely); what it held is tried again with the next one
    this.owed = new Map(); // card id → its pictures not written yet (as db.js: putCard has them): the cards whose write failed
    this.paying = false;
    this.againT = 0;
    this.told = true; // whether all was well when the interface was last told
    this.recs = new Map(); // book id → its record
    this.cards = new Map(); // card id → the card
    this.track = null; // the reading time (track.js)
    this.rowsBy = new Map(); // book id → { outline, pages, rtl, own, deep, rows }: the rows last made for it
    this.off = new Map(); // book id → { day, done, recall }: what ticks taken away today took with them (see tick)
    this.flip = null; // the last tick that was pressed: { id, k, day, was, now } (was, now: the record's ticks and recalls, as JSON)
    this.dirty = new Set(); // ids of records that changed and are not written yet
    this.saveT = 0;
    this.day = null; // the day the counts were last made for
    this.badge = null; // the number last put on the Dock icon
    this.turnT = 0;
    this.starting = null;
  }

  // ------------------------------------------------------------------ start
  /** Read everything in, start the reading time, count. Asked again, it gives the same promise. */
  init() {
    return (this.starting ||= this.start());
  }

  async start() {
    const [recs, cards] = await Promise.all([db.allRecs(), db.allCards()]);
    this.kept = !!(recs && cards);
    for (const x of recs || []) {
      const rec = db.cleanRec(x);
      if (rec) this.recs.set(rec.id, rec);
    }
    for (const x of cards || []) {
      const card = db.cleanCard(x);
      if (card) this.cards.set(card.id, card);
    }
    this.loaded = true;
    this.day = this.today();
    // (whatever goes wrong from here on, the records and cards are there)
    try {
      this.track = new Tracker(this.app, this);
      this.track.start();
    } catch (err) {
      console.warn('study: no reading time', err);
    }
    try {
      this.watch();
    } catch (err) {
      console.warn('study: the turn of the day is not watched', err);
    }
    this.tell('load', null);
  }

  /** The day turns at four in the morning, also while the app is open: one timer aimed at it, and a look whenever the
   *  window comes back. (No timer is set further ahead than ten minutes: asleep, a Mac stops the clock they run by.) */
  watch() {
    const look = () => {
      if (this.sync()) this.say('load', null);
    };
    const aim = () => {
      clearTimeout(this.turnT);
      this.turnT = setTimeout(() => {
        look();
        aim();
      }, Math.min(Math.max(0, db.nextTurn() - Date.now()) + 1000, LOOK));
    };
    aim();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      look();
      aim();
    });
    window.addEventListener('focus', look);
  }

  // ------------------------------------------------------------------ settings
  /** A setting is changed: idle (minutes: 2, 5 or 10), recall (true or false). → what it is now. With the key alone: what it is. */
  setting(key, value) {
    if (value === undefined || !(key in this.set)) return this.set[key];
    const next = db.cleanSet({ ...this.set, [key]: value });
    if (next[key] === this.set[key]) return this.set[key];
    this.set = next;
    prefs.set(KEY, JSON.stringify(next));
    this.tell('set', null);
    return next[key];
  }

  today() {
    return dayOf(Date.now());
  }

  // ------------------------------------------------------------------ books
  /** The book's meta as it is now: the one the reader holds if the book is open, else the library's; null if there is
   *  no such book. */
  metaOf(id) {
    const r = this.app.reader;
    if (r && r.isOpen && r.meta && r.meta.id === id) return r.meta;
    return (this.app.metas || []).find((m) => m.id === id) || null;
  }

  /** The library's metas (the open book's as the reader holds it): all, one book's, or those of a shelf ('' for the
   *  books on none). */
  books({ book = null, shelf = null } = {}) {
    const r = this.app.reader;
    const open = r && r.isOpen && r.meta ? r.meta : null;
    return (this.app.metas || []).map((m) => (open && open.id === m.id ? open : m)).filter((m) => (book == null || m.id === book) && (shelf == null || (m.shelf || '') === shelf));
  }

  // ------------------------------------------------------------------ records
  /** The book's record; never null. (Before init() is through: an empty one that is not kept.) */
  rec(id) {
    let rec = this.recs.get(id);
    if (!rec) {
      rec = db.newRec(id);
      if (this.loaded) this.recs.set(id, rec);
    }
    return rec;
  }

  /** The record changed: it is written within 400 ms, and at once on saveNow(). */
  touch(id) {
    const rec = this.recs.get(id);
    if (!this.loaded || !rec) return;
    rec.at = Date.now();
    this.dirty.add(id);
    // one timer for all of them, and a later change does not push it back: reading touches a record again and again
    if (!this.saveT)
      this.saveT = setTimeout(() => {
        this.saveT = 0;
        this.flush();
      }, WAIT);
  }

  /** Write what changed. One that could not be written waits for the next time; so does the record of a book that is
   *  not in the library (nothing is kept about a book that is gone, and one on its way in is there the next time). */
  flush() {
    const here = new Set((this.app.metas || []).map((m) => m.id));
    const list = [...this.dirty].filter((id) => here.has(id)).map((id) => this.recs.get(id)).filter(Boolean);
    for (const r of list) this.dirty.delete(r.id);
    if (!this.kept) return;
    if (!list.length) return void this.pay();
    db.putRecs(list).then((ok) => {
      if (!ok) for (const r of list) if (this.recs.get(r.id) === r) this.dirty.add(r.id);
      this.wrote(ok);
    });
  }

  /** Is what you do here being kept? Not while the database cannot be read or written: the Study panel says so. (Not
   *  written: that is tried again and again. Not read, `kept` is false: only the next start of the app can.) */
  get safe() {
    return !this.loaded || (this.kept && !this.stuck && !this.owed.size);
  }

  /** What became of a write. The Study panel says when nothing can be kept, and no longer does once all of it is. */
  wrote(ok) {
    const again = ok && this.stuck; // (there is room again: whatever waited is written now)
    this.stuck = !ok;
    if (this.told !== this.safe) {
      this.told = this.safe;
      this.say('load', null);
    }
    clearTimeout(this.againT);
    if (!ok) this.againT = setTimeout(() => this.flush(), AGAIN);
    else if (again) this.flush();
    else this.pay();
  }

  /** A card is written as it now is, or taken out if it is gone; pics as db.js: putCard has them. Rejected if that could
   *  not be done: whoever made the change says so. (The card is as it was changed all the same, and is written with
   *  the next thing that can be.) */
  async put(id, pics = null) {
    const owing = this.owed.get(id);
    const all = owing ? { ...owing, ...pics } : pics;
    const card = this.cards.get(id);
    const ok = this.kept && (await (card ? db.putCard(card, all) : db.dropCard(id)));
    if (!ok) this.owe(id, all);
    else if (this.owed.get(id) === owing) this.owed.delete(id); // (else another write of it failed meanwhile)
    if (this.kept) this.wrote(ok);
    if (!ok) throw new Error('it could not be written');
  }

  owe(id, pics = null) {
    this.owed.set(id, { ...this.owed.get(id), ...pics });
  }

  /** The cards still owed are written, if that can be done now: one after another, each picture in hand no longer than it
   *  takes to write it. */
  async pay() {
    if (this.paying || !this.kept || !this.owed.size) return;
    this.paying = true;
    for (const id of [...this.owed.keys()]) await this.put(id).catch(() => {});
    this.paying = false;
  }

  /** The app is being put away or closed (main.js: saveNow): the reading time still running is counted, and every
   *  record that waits is written now. */
  saveNow() {
    if (!this.loaded) return;
    try {
      if (this.track) this.track.settle();
    } catch (err) {
      console.warn('study: the reading time could not be settled', err);
    }
    clearTimeout(this.saveT);
    this.saveT = 0;
    this.flush();
  }

  /** The record, made to fit the book as it is now: seconds for each of its pages. (A book made from a text that was
   *  set anew has other pages: what is kept by page moves to the same share of the book.) */
  fit(meta) {
    const rec = this.rec(meta.id);
    if (!(meta.pages > 0)) return rec;
    const was = rec.dwell.length;
    if (db.refit(rec, meta.pages)) {
      this.rowsBy.delete(meta.id);
      if (was) this.touch(meta.id);
    }
    // (days of which version 1.0 did not say who set them, all of them those of your own parts. Beside the chapters of a book
    // such a part is an assignment, and its day stays. Where the list is of nothing else the days were laid over it, as a rule)
    for (const k of Object.keys(rec.hand)) {
      if (rec.hand[k] !== 2) continue;
      if ((meta.outline || []).length) rec.hand[k] = 1;
      else delete rec.hand[k];
      this.touch(meta.id);
    }
    // (parts whose pages were typed before it was known what is printed on them: the printed numbers were meant)
    if (namesKnown(meta) && rec.own.some((o) => o.typed)) {
      const nums = new Numbers(meta);
      for (const o of rec.own) {
        if (o.typed) Object.assign(o, typedRange(nums, o.typed, o.from, !!meta.rtl));
        delete o.typed;
      }
      this.rowsBy.delete(meta.id);
      this.touch(meta.id);
    }
    return rec;
  }

  // ------------------------------------------------------------------ chapters
  /** The book's parts as rows (plan.js: rowsOf), made anew only when its outline, its pages, the parts added by hand or
   *  the depth changed. */
  rows(meta) {
    if (!this.loaded) return [];
    const rec = this.fit(meta);
    const c = this.rowsBy.get(meta.id);
    if (c && c.pages === meta.pages && c.rtl === !!meta.rtl && c.own === rec.own && c.deep === rec.deep && db.sameOutline(c.outline, meta.outline)) {
      c.outline = meta.outline;
      return c.rows;
    }
    const rows = rowsOf(meta, rec);
    this.rowsBy.set(meta.id, { outline: meta.outline, pages: meta.pages, rtl: !!meta.rtl, own: rec.own, deep: rec.deep, rows });
    return rows;
  }

  /**
   * Tick a part (and all under it), or take the tick away (from all under it and from what it is part of). Ticked by
   * hand, it will be asked for from memory; unticked, no more. → false if nothing changed.
   * One stray press on a chapter would so cost all the days and recalls of what is in it. So the same tick pressed once
   * more on the same day puts all of it back as it was; and what a tick taken away took with it is remembered for the
   * rest of the day, for the parts that are ticked again one by one.
   */
  tick(meta, k, on) {
    if (!this.loaded) return false;
    const rows = this.rows(meta);
    const rec = this.rec(meta.id);
    const i = rows.findIndex((r) => r.k === k);
    if (i < 0 || isDone(rec, rows, i) === !!on) return false;
    const day = this.today();
    const packed = () => JSON.stringify([rec.done, rec.recall]);
    const before = packed();
    const f = this.flip;
    let off = this.off.get(meta.id);
    if (!off || off.day !== day) this.off.set(meta.id, (off = { day, done: {}, recall: {} }));
    if (f && f.id === meta.id && f.k === k && f.day === day && f.now === before) [rec.done, rec.recall] = JSON.parse(f.was);
    else {
      const was = { done: { ...rec.done }, recall: { ...rec.recall } };
      // (plan.js gives the ticks anew; one that changes the record itself gives nothing)
      const done = daysFrom(on ? tick(rec, rows, i, day) : untick(rec, rows, i), rec);
      if (done) rec.done = done;
      // (a recall lasts only as long as its part is ticked)
      const all = doneAll(rec, rows);
      db.followTick(rec, rows, (j) => all[j], k, !!on, day, this.set.recall);
      if (on) db.putBack(rec, rows, all, k, off, was);
      else db.takeOff(rec, was, off);
    }
    for (const what of ['done', 'recall']) for (const x of Object.keys(off[what])) if (x in rec[what]) delete off[what][x]; // (there again)
    // (“Never ask about it again” holds until the part itself is ticked anew: that is now. One recalled to the end stays so.)
    // (… and a part ticked while recall was off has none to come back: it gets one now, unless the one over it, or one under
    // it, is asked for.)
    if (on && this.set.recall) {
      const r = rec.recall[k];
      const asked = () => [...above(rows, i), ...under(rows, i)].some((j) => rec.recall[rows[j].k]);
      if (r ? r.done && r.step < LADDER.length : !asked()) rec.recall[k] = startRecall(day);
    }
    this.flip = { id: meta.id, k, day, was: before, now: packed() };
    this.touch(meta.id);
    this.tell('plan', meta.id);
    return true;
  }

  /** All a list of a book's parts shows (plan.js: listOf): the rows as deep as the list goes, and beside each whether it is
   *  read, the seconds read in it and how much of it was seen; and the sums over them. */
  planOf(meta) {
    const rows = this.rows(meta);
    return listOf(this.rec(meta.id), rows, this.pace(meta.id));
  }

  /** Which of the rows planOf gives you are in at this page (-1: none). */
  rowAt(meta, page) {
    const rows = this.rows(meta);
    return placeOf(this.rec(meta.id), rows, page);
  }

  /** The day a part is to be read by, set by hand; null: none. */
  setDue(meta, k, day) {
    if (!this.loaded) return false;
    const rec = this.rec(meta.id);
    if (day == null) {
      if (!(k in rec.due)) return false;
      delete rec.due[k];
      delete rec.hand[k];
    } else {
      if (!Number.isFinite(day) || rec.due[k] === Math.round(day)) return false;
      rec.due[k] = Math.round(day);
      rec.hand[k] = 1;
    }
    this.touch(meta.id);
    this.tell('plan', meta.id);
    return true;
  }

  /** Dates for all that is not read yet, from today to lastDay, by the pages (plan.js: spreadDates). The dates there
   *  were are gone, but for those that were set by hand: what is to be read for Tuesday stays so. */
  planDates(meta, lastDay) {
    if (!this.loaded || !Number.isFinite(lastDay)) return false;
    const rows = this.rows(meta);
    const rec = this.rec(meta.id);
    const day = this.today();
    const due = daysFrom(spreadDates(rec, rows, rec.deep, day, Math.max(day, Math.round(lastDay)), !!meta.rtl), rec);
    if (due) {
      for (const k of Object.keys(rec.hand)) if (k in rec.due) due[k] = rec.due[k];
      rec.due = due;
    }
    this.touch(meta.id);
    this.tell('plan', meta.id);
    return true;
  }

  clearDates(meta) {
    const rec = this.loaded ? this.rec(meta.id) : null;
    if (!rec || !Object.keys(rec.due).length) return false;
    rec.due = {};
    rec.hand = {};
    this.touch(meta.id);
    this.tell('plan', meta.id);
    return true;
  }

  /** A part of your own: a title and the pages it runs over. → its key, or null if it is none. */
  addOwn(meta, { title, from, to, typed = null } = {}) {
    const name = String(title ?? '').trim().slice(0, 200);
    const n = meta.pages | 0;
    if (!this.loaded || !name || !Number.isFinite(from) || !Number.isFinite(to) || n < 1) return null;
    const rec = this.fit(meta);
    const a = Math.min(n, Math.max(1, Math.round(Math.min(from, to))));
    const b = Math.min(n, Math.max(a, Math.round(Math.max(from, to))));
    let k;
    do k = 'own:' + Math.random().toString(36).slice(2, 8);
    while (k.length < 8 || rec.own.some((o) => o.k === k));
    if (this.track) this.track.parted(meta.id);
    rec.own.push({ k, title: name, from: a, to: b, ...(typed && { typed }) });
    this.rowsBy.delete(meta.id);
    if (this.track) this.track.parted(meta.id);
    this.touch(meta.id);
    this.tell('plan', meta.id);
    return k;
  }

  /** … and gone again, with its tick, its date, its recall and its seconds. */
  removeOwn(meta, k) {
    const rec = this.loaded ? this.rec(meta.id) : null;
    const i = rec ? rec.own.findIndex((o) => o.k === k) : -1;
    if (i < 0) return false;
    if (this.track) this.track.parted(meta.id);
    rec.own.splice(i, 1);
    for (const o of [rec.done, rec.due, rec.hand, rec.recall, rec.per]) delete o[k];
    this.rowsBy.delete(meta.id);
    if (this.track) this.track.parted(meta.id);
    this.touch(meta.id);
    this.tell('plan', meta.id);
    return true;
  }

  /** How deep the list goes: 0 … 3, or null for as plan.js sees fit. */
  setDeep(meta, deep) {
    if (!this.loaded) return false;
    const rec = this.rec(meta.id);
    const v = deep == null || !Number.isFinite(deep) ? null : Math.min(3, Math.max(0, Math.round(deep)));
    if (rec.deep === v) return false;
    rec.deep = v;
    this.rowsBy.delete(meta.id);
    this.touch(meta.id);
    this.tell('plan', meta.id);
    return true;
  }

  /** The parts with a date that is past or within a week, and not read: [{ meta, row, day, late }], the earliest first. */
  partsDue({ book = null, shelf = null } = {}) {
    const out = [];
    if (!this.loaded) return out;
    const day = this.today();
    for (const meta of this.books({ book, shelf })) {
      const rec = this.recs.get(meta.id);
      if (!rec || !Object.keys(rec.due).length) continue;
      const rows = this.rows(meta);
      const done = doneAll(rec, rows);
      for (const p of db.partsDueOf(rec, rows, (i) => done[i], day)) out.push({ meta, ...p });
    }
    return out.sort((a, b) => a.day - b.day);
  }

  /** How many pages of a part are still to be read: not those that have lain open, nor those of what is ticked in it. */
  pagesLeft(meta, row) {
    return leftIn(this.rec(meta.id), this.rows(meta), row.i);
  }

  // ------------------------------------------------------------------ reading time
  secsOn(day) {
    return db.secsOn(this.here(), day);
  }

  secsBetween(day0, day1) {
    return db.secsBetween(this.here(), day0, day1);
  }

  /** The records of the books that are in the library. (One of a book that is gone stays behind if it could not be taken away.) */
  here() {
    return (this.app.metas || []).map((m) => this.recs.get(m.id)).filter(Boolean);
  }

  bookSecs(id) {
    const rec = this.recs.get(id);
    return rec ? rec.secs : 0;
  }

  /** Seconds a page of this book takes you. */
  pace(id) {
    return db.paceOf(this.recs.values(), id);
  }

  // ------------------------------------------------------------------ cards
  /** A book's cards, the oldest first. */
  cardsOf(bookId) {
    return [...this.cards.values()].filter((c) => c.book === bookId).sort((a, b) => a.made - b.made || (a.id < b.id ? -1 : 1));
  }

  card(id) {
    return this.cards.get(id) || null;
  }

  /** A new card. draft { book, page, front: { t }, back: { t }, box, pics: { f, b } }, each picture { blob, bytes, w, h }.
   *  → the card, or null if there is nothing on either side. Rejected if it could not be written. */
  async addCard({ book, page = null, front = null, back = null, box = null, v = null, u = null, pics = null } = {}) {
    if (!this.loaded || !book) return null;
    const words = (s) => String((s && s.t) ?? '').trim();
    const now = Date.now();
    const card = db.cleanCard({ id: db.newId('c'), book, page, made: now, day: dayOf(now), front: { t: words(front), pic: !!(pics && pics.f) }, back: { t: words(back), pic: !!(pics && pics.b) }, box, v, u });
    if (db.blankCard(card)) return null;
    this.cards.set(card.id, card);
    this.tell('cards', book);
    await this.put(card.id, { f: (pics && pics.f) || null, b: (pics && pics.b) || null });
    return card;
  }

  /** A card was written on: its words, its page and box, whether it is put aside. pics { f, b }: a picture to put on
   *  that side, null to take it off; a side not named keeps what it has. → the card as it is kept, or null if there is none. */
  async saveCard(card, pics = null) {
    const live = this.loaded && card ? this.cards.get(card.id) : null;
    if (!live) return null;
    for (const [side, key] of [['front', 'f'], ['back', 'b']]) {
      const from = card[side] || live[side];
      const pic = pics ? pics[key] : undefined;
      live[side] = { t: String(from.t ?? '').trim(), pic: pic === undefined ? live[side].pic : !!pic };
    }
    if (card.page !== undefined) {
      const page = Number.isFinite(card.page) ? Math.max(1, Math.round(card.page)) : null;
      if (page !== live.page) (delete live.at, delete live.v, delete live.u); // (they are places on that page)
      live.page = page;
    }
    if (card.box !== undefined) live.box = Array.isArray(card.box) && card.box.length === 4 && card.box.every(Number.isFinite) ? card.box.slice() : null;
    if (card.off !== undefined) live.off = card.off === true;
    this.tell('cards', live.book);
    await this.put(live.id, pics);
    return live;
  }

  /** A card is thrown away, with its pictures. */
  async dropCard(id) {
    const card = this.loaded ? this.cards.get(id) : null;
    if (!card) return false;
    this.cards.delete(id);
    this.tell('cards', card.book);
    await this.put(id);
    return true;
  }

  /** The picture on a card's side ('f' front, 'b' back): { blob, bytes, w, h }, or null. */
  pic(cardId, side) {
    return this.loaded ? db.getPic(cardId, side) : Promise.resolve(null);
  }

  /** The cards for a sitting, in the order they are asked (cards.js: queueOf). The day's review: those that are due,
   *  and new ones from the day after they were made. drill: every card of the book or shelf. Never one that is put aside. */
  queue({ book = null, shelf = null, drill = false } = {}) {
    if (!this.loaded) return [];
    const day = this.today();
    const ids = new Set(this.books({ book, shelf }).map((m) => m.id));
    return queueOf(db.reviewPool([...this.cards.values()], ids, day, drill), day, { book, shelfBooks: shelf == null ? null : ids, drill });
  }

  /** A grade for a card: 1 again, 2 hard, 3 good, 4 easy. It counts only if the card is new or due; else it was practice.
   *  → { recorded, was }: was is what ungrade() needs to take it back. */
  grade(card, g) {
    const live = this.loaded && card ? this.cards.get(card.id) : null;
    const got = live ? db.graded(live, g, this.today()) : null;
    if (!got) return { recorded: false };
    const was = { sched: live.sched, log: live.log };
    live.sched = got.sched;
    live.log = got.log;
    this.put(live.id).catch(() => {}); // (that it was not written, the Study panel says)
    this.tell('cards', live.book);
    return { recorded: true, was };
  }

  /** The wrong key: the card is as it was before that grade. → false if it has gone meanwhile. */
  ungrade(id, was) {
    const live = this.loaded && was ? this.cards.get(id) : null;
    if (!live) return false;
    live.sched = was.sched;
    live.log = was.log;
    this.put(live.id).catch(() => {});
    this.tell('cards', live.book);
    return true;
  }

  // ------------------------------------------------------------------ recall
  /** The ticked parts that are to be told back from memory by now: [{ meta, row, state }], the longest waiting first. */
  recallsDue({ book = null, shelf = null } = {}) {
    const out = [];
    if (!this.loaded || !this.set.recall) return out;
    const day = this.today();
    for (const meta of this.books({ book, shelf })) {
      const rec = this.recs.get(meta.id);
      if (!rec || !Object.keys(rec.recall).length) continue;
      const rows = this.rows(meta);
      const done = doneAll(rec, rows);
      for (const p of db.recallsDueOf(rec, rows, (i) => done[i], day)) out.push({ meta, ...p });
    }
    return out.sort((a, b) => a.state.due - b.state.due);
  }

  /** How it went: 'got', 'part' or 'lost'. → the recall as it stands now, or null if none was due. */
  answerRecall(meta, k, grade) {
    const rec = this.loaded ? this.recs.get(meta.id) : null;
    const state = rec && rec.recall[k];
    if (!state || !isDue(state, this.today()) || !['got', 'part', 'lost'].includes(grade)) return null;
    rec.recall[k] = recallResult(state, grade, this.today());
    this.touch(meta.id);
    this.tell('recall', meta.id);
    return rec.recall[k];
  }

  /** The wrong answer: the recall is as it was before it (state, as recallsDue gave it). → false if it has gone meanwhile. */
  unanswerRecall(meta, k, state) {
    const rec = this.loaded ? this.recs.get(meta.id) : null;
    if (!rec || !state || !rec.recall[k]) return false;
    rec.recall[k] = state;
    this.touch(meta.id);
    this.tell('recall', meta.id);
    return true;
  }

  /** Never ask about this part again (until it is ticked anew). */
  dropRecall(meta, k) {
    const rec = this.loaded ? this.recs.get(meta.id) : null;
    const state = rec && rec.recall[k];
    if (!state || state.done) return false;
    rec.recall[k] = { ...state, due: null, done: true };
    this.touch(meta.id);
    this.tell('recall', meta.id);
    return true;
  }

  // ------------------------------------------------------------------ counts
  /** What waits today: cards and recalls that are due, parts to be read that are late or due within a week, open questions. */
  counts() {
    if (!this.loaded) return { cards: 0, recalls: 0, late: 0, soon: 0, questions: 0 };
    const parts = this.partsDue();
    const late = parts.filter((p) => p.late).length;
    return { cards: this.queue().length, recalls: this.recallsDue().length, late, soon: parts.length - late, questions: db.countAsks(this.books()) };
  }

  /** The number on the Dock icon follows (cards and recalls that are due). → true if the day has turned since the last look. */
  sync() {
    if (!this.loaded) return false;
    const day = this.today();
    const turned = this.day !== day;
    this.day = day;
    try {
      const { cards, recalls } = this.counts();
      const n = cards + recalls;
      if (n !== this.badge) {
        this.badge = n;
        const native = window.folioNative;
        if (native && native.setBadge) Promise.resolve(native.setBadge(n ? String(n) : null)).catch(() => {});
      }
    } catch (err) {
      console.warn('study: what waits could not be counted', err);
    }
    return turned;
  }

  /** Something changed: the number on the Dock follows, and the interface is told (ui-study.js: onStudy).
   *  kind: 'load' (anything may have), 'plan', 'time', 'cards', 'recall', 'set'. */
  tell(kind, id = null) {
    if (!this.loaded) return;
    if (this.sync() && kind !== 'load') this.say('load', null);
    this.say(kind, id);
  }

  say(kind, id) {
    const ui = this.app.ui;
    try {
      if (ui && ui.onStudy) ui.onStudy(kind, id);
    } catch (err) {
      console.warn('study: the interface could not follow', err);
    }
  }

  // ------------------------------------------------------------------ the library
  /** Books came or went (main.js: loadLibrary). */
  libraryChanged() {
    if (!this.loaded) return;
    const ids = new Set((this.app.metas || []).map((m) => m.id));
    for (const id of [...this.rowsBy.keys()]) if (!ids.has(id)) this.rowsBy.delete(id);
    this.tell('load', null);
  }

  /** A book was removed: its record, its cards and their pictures go with it. */
  async bookGone(id) {
    await this.starting; // (never fails: see start)
    this.recs.delete(id);
    this.dirty.delete(id);
    this.rowsBy.delete(id);
    this.off.delete(id);
    for (const c of [...this.cards.values()]) {
      if (c.book !== id) continue;
      this.cards.delete(c.id);
      this.owed.delete(c.id);
    }
    await db.dropBook(id);
  }

  /** A book made from a text was set anew (main.js: resetNow) and has other pages: its cards, and the parts added by
   *  hand, go along with their words. follow(page, v, at) → { page, at }: where that is now which stood v of the way down
   *  the page, or which is at the word `at` (textbook.js: followed). */
  bookReset(meta, follow) {
    if (!this.loaded) return;
    const rec = this.recs.get(meta.id);
    if (rec) {
      rec.own = rec.own.map((o) => db.ownMoved(o, follow));
      rec.dwell = db.fitDwell(rec.dwell, meta.pages);
      this.rowsBy.delete(meta.id);
      this.touch(meta.id);
    }
    const cards = this.cardsOf(meta.id).filter((c) => c.page);
    for (const c of cards) db.cardMoved(c, follow);
    if (cards.length && this.kept)
      db.allIn({ cards }).then((ok) => {
        if (!ok) for (const c of cards) this.owe(c.id);
        this.wrote(ok);
      });
    this.tell('load', null);
  }

  /** What the red bin in a book's details says it will do. */
  removeLabel(id) {
    const n = this.loaded ? this.cardsOf(id).length : 0;
    return n ? `Remove it, with its marks and ${n} ${n === 1 ? 'card' : 'cards'}` : 'Remove it, with its marks';
  }

  /** … and the one in the list of all books, for the ones picked there. */
  removeManyLabel(ids) {
    const gone = new Set(ids);
    const n = this.loaded ? [...this.cards.values()].filter((c) => gone.has(c.book)).length : 0;
    return n ? `Delete them, with ${n} ${n === 1 ? 'card' : 'cards'}` : 'Delete them';
  }

  /**
   * A backup was brought back (main.js: bringBack): what it holds of all this is joined to what is here (db.js:
   * mergeStudy). parts: the backup's files, Map(name → Blob); same: Map(the backup's id of a book → that book's meta
   * here), as backup.js: restoreBackup found them. → 'taken'; 'none': there was nothing of it in the backup; 'unread': it
   * could not be read; 'unsaved': it is here, but not written yet (`safe` is false then).
   */
  async takeBack(parts, same) {
    try {
      const file = parts && parts.get(db.STUDY_FILE);
      if (!file || !same || !same.size) return 'none';
      await this.init();
      const back = db.readStudy(await file.text());
      if (!back) {
        console.warn('study: the backup’s study.json cannot be read');
        return 'unread';
      }
      const where = new Map([...same].map(([was, m]) => [was, { id: m.id, pages: m.pages, follow: m.follow }]));
      const here = { recs: this.recs, cards: this.cards };
      // the pictures first (that takes a while), then the joining in one go, so that nothing changes under it
      const had = new Map();
      for (const p of db.mergeStudy(here, back, where, (f) => parts.has(f)).pics) {
        // (copies: slices of the chosen file would be gone with it; and their bytes, for a Blob can be lost: db.js, stored)
        had.set(p.file, { bytes: await parts.get(p.file).arrayBuffer(), type: db.picType(p.type) });
      }
      const got = db.mergeStudy(here, back, where, (f) => had.has(f));
      for (const r of got.recs) {
        const live = this.recs.get(r.id);
        if (live) Object.assign(live, r);
        else this.recs.set(r.id, r);
        this.rowsBy.delete(r.id);
      }
      for (const c of got.cards) this.cards.set(c.id, c);
      const recs = got.recs.map((r) => this.recs.get(r.id));
      const pics = got.pics.map((p) => ({ id: p.id, card: p.card, ...had.get(p.file), w: p.w, h: p.h }));
      const ok = this.kept && (await db.allIn({ recs, cards: got.cards, pics }));
      if (this.kept && !ok) {
        for (const r of recs) this.dirty.add(r.id);
        for (const c of got.cards) this.owe(c.id, Object.fromEntries(pics.filter((p) => p.card === c.id).map((p) => [p.id.slice(-1), p])));
      }
      if (this.kept) this.wrote(ok);
      this.tell('load', null);
      return ok ? 'taken' : 'unsaved';
    } catch (err) {
      console.warn('study: what the backup held could not be taken in', err);
      return 'unread';
    }
  }
}
