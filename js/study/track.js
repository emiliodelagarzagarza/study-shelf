// The time a book is read for, taken while it lies open. A stretch of reading runs while a book is open to be read
// (the reader's phase 'reading'), the page can be seen and no review is up over it. What the reader does in that time
// is passed to the clock (clock.js) as touches; the seconds the clock answers with go into the book's record
// (study.js: Rec):
//
//   secs          the book's total
//   days[day]     the same by day (schedule.js: dayOf, the day the counted gap began on)
//   per[k]        by part: the deepest row of the list that has the page you are at, and every hand-made part that has it
//   dwell[p - 1]  by page: every page that lies open gets them, both of a pair
//
// The record is changed in memory at once and handed to study.js to be written every half minute at most, when a
// stretch ends and when the app is put away. study.js makes the one Tracker there is, once its records are read, and
// keeps it as study.track. Three lines in js/ui.js and js/ui-panel.js tell it that a book has come to lie open, that
// the bar over it was brought up to date, and that it is being shut; everything else it hears, or sees, for itself.

import { Clock, IDLE } from './clock.js';
import { dayOf } from './schedule.js';
import { rowsAt } from './plan.js';

const EVERY = 30000; // ms: while a book is read, its record goes to the disk this often and no oftener
const MOST = 65535; // the seconds a page can count (Uint16Array)
export const DAYS_KEPT = 400; // days whose seconds are kept one by one

/** The days of a record ({ [day]: seconds }) without those that lie further back than `keep` days. The same object
 *  where none does. */
export function keptDays(days, today, keep = DAYS_KEPT) {
  const old = Object.keys(days).filter((d) => !(+d > today - keep));
  if (!old.length) return days;
  const out = { ...days };
  for (const d of old) delete out[d];
  return out;
}

export class Tracker {
  /** env { win, doc, now }: stand-ins for window, document and Date.now, for the tests. */
  constructor(app, study, env = {}) {
    this.app = app;
    this.study = study;
    this.win = env.win || (typeof window !== 'undefined' ? window : null);
    this.doc = env.doc || (typeof document !== 'undefined' ? document : null);
    this.now = env.now || (() => Date.now());
    this.clock = new Clock();
    this.id = null; // the book whose time is running (null: none is)
    this.page = 0; // the page you are at in it,
    this.pages = []; // the page or two that lie open,
    this.keys = []; // the parts the time there goes to,
    this.fits = 0; // and how many pages the record had a place for when they were looked at
    this.unsaved = false; // seconds in the record that the disk and the panels have not been told of
    this.timer = 0;
    this.px = this.py = null; // where the pointer was last
  }

  // ------------------------------------------------------------------ what it hears
  /** Begin to listen (study.js, once, when the records are read). In the capture phase and on the window: a touch
   *  counts wherever it lands and whoever stops it. A book that lies open already has its time from here. */
  start() {
    const { win, doc } = this;
    if (win && doc) {
      const how = { capture: true, passive: true };
      for (const type of ['pointerdown', 'wheel', 'keydown']) win.addEventListener(type, () => this.touched(), how);
      win.addEventListener('pointermove', (e) => this.moved(e), how);
      doc.addEventListener('visibilitychange', () => (doc.visibilityState === 'visible' ? this.begin() : this.end()));
      win.addEventListener('pagehide', () => this.end());
      // The review layer comes and goes with no event of its own, so its `hidden` is watched: the time stands still
      // from the moment the layer is up and runs again from the moment it is gone, touch or no touch.
      const layer = doc.getElementById('review');
      if (layer && win.MutationObserver) new win.MutationObserver(() => this.reviewed()).observe(layer, { attributes: true, attributeFilter: ['hidden'] });
    }
    this.begin();
  }

  /** What the three lines in the app's own files call goes through here: whatever goes wrong with the counting, in this
   *  file or in study.js, a book still opens, turns its pages and shuts. */
  safely(what) {
    try {
      what();
    } catch (err) {
      console.warn('study: the reading time could not be counted', err);
    }
  }

  /** A book has come to lie open (ui-panel.js: onOpened). After its pages were set anew that comes a second time with
   *  no shutting between: then the time runs on, and the pages are looked at afresh. */
  opened() {
    this.safely(() => {
      if (!this.id) return this.begin();
      this.count('touch'); // (what has run belongs to the pages as they were)
      const meta = this.app.reader.meta;
      if (!meta || meta.id !== this.id) {
        this.end();
        return this.begin();
      }
      this.study.fit(meta); // (other pages now: study.js brings the record to them)
      this.look();
    });
  }

  /** The bar over the book was brought up to date (ui.js: updateReaderBar): for another page, but also for a tool, a
   *  bookmark, an undo, and once while the book is still opening. Only other pages count, and they count as a touch. */
  paged() {
    this.safely(() => {
      if (!this.id || this.app.reader.phase !== 'reading') return;
      const view = this.view();
      if (this.same(view)) return;
      this.count('touch'); // (the time up to now belongs to the pages that lay open until now)
      this.look(view);
    });
  }

  /** A part of your own is about to be added to a book or taken off it, and again when it has been (study.js): what has
   *  run belongs to the parts as they were, and the time from here on to those there are now. */
  parted(id) {
    this.safely(() => {
      if (this.id === id && this.reading) this.count('touch');
    });
  }

  /** The book is being shut (ui.js: setReading(false)). */
  closed() {
    this.safely(() => this.end());
  }

  /** A key, the pointer pressed, the wheel. One that finds a book open with no time running starts it, so no start is
   *  missed for good; one that finds the time running where it may not ends it. */
  touched() {
    if (!this.id) return this.begin();
    if (!this.reading) return this.end(); // (a change no one told of)
    this.count('touch');
  }

  /** The pointer moved: a touch where it has gone somewhere. (A browser may report a move when what lies under a
   *  pointer at rest has changed; that is no sign of a reader.) */
  moved(e) {
    if (e.clientX === this.px && e.clientY === this.py) return;
    this.px = e.clientX;
    this.py = e.clientY;
    this.touched();
  }

  /** The review layer has come up over the book, or has gone from it. */
  reviewed() {
    if (this.asked) this.end(this.now()); // (up to this moment the book was read)
    else this.begin();
  }

  /** The app is being put away (study.js: saveNow, before it writes): the stretch ends here, and what it counted is in
   *  the record. Asked again, or with no book open, this does nothing. Should the app stay after all, the next touch
   *  begins another stretch. */
  settle() {
    this.end();
  }

  // ------------------------------------------------------------------ a stretch
  /** Is a review up over the book? (ui-review.js says so in ui.reviewing; its layer is #review.) */
  get asked() {
    const ui = this.app.ui;
    if (ui && ui.reviewing) return true;
    const layer = this.doc && this.doc.getElementById('review');
    return !!(layer && !layer.hidden);
  }

  /** May time run? A book lies open to be read, the page can be seen, nothing is being asked. */
  get reading() {
    const r = this.app.reader;
    if (!r || !r.isOpen || r.phase !== 'reading' || !r.meta) return false;
    if (this.doc && this.doc.visibilityState !== 'visible') return false;
    return !this.asked;
  }

  /** The gap the reader may leave before it is taken for going away, in ms (the setting, in minutes). */
  get idle() {
    const m = this.study.set && this.study.set.idle;
    return (Number.isFinite(m) && m > 0 ? m : IDLE) * 60000;
  }

  begin() {
    if (this.id || !this.reading || !this.study.loaded) return;
    const meta = this.app.reader.meta;
    const rec = this.study.fit(meta); // (the record, with a place for every page the book has now)
    this.id = meta.id;
    const days = keptDays(rec.days, dayOf(this.now()));
    if (days !== rec.days) {
      rec.days = days;
      this.unsaved = true;
    }
    this.look();
    this.clock.idle = this.idle;
    this.clock.start(this.now());
    this.timer = setInterval(() => this.tick(), EVERY);
  }

  /** The stretch is over at t: what ran since the last touch counts by the rule. Where no time is told and a review is
   *  found up over the book, nobody knows how long the book was read before it came: then the stretch ends with its
   *  last touch. */
  end(t = this.asked ? this.clock.last : this.now()) {
    if (!this.id) return;
    const id = this.id;
    try {
      this.count('stop', t);
    } finally {
      // (also where the counting failed: a stretch that cannot be counted is over all the same, and nothing is left running)
      clearInterval(this.timer);
      this.id = null;
      this.page = 0;
      this.pages = this.keys = [];
    }
    this.save(id);
  }

  /** Every half minute of a stretch: what is certain of the time since the last touch, and the record to the disk. */
  tick() {
    if (!this.id) return;
    if (!this.reading) return this.end(); // (a change no one told of)
    this.count('flush');
    const view = this.view();
    if (!this.same(view)) this.look(view); // (other pages with no word to the bar: from here on the time is theirs)
    this.save(this.id);
  }

  /** Ask the clock ('touch', 'flush' or 'stop') at time t, and credit what it answers with. */
  count(how, t = this.now()) {
    const began = this.clock.last;
    this.clock.idle = this.idle;
    const secs = this.clock[how](t);
    if (secs > 0) this.credit(secs, began);
    // (a part was added or taken off meanwhile: from here on the time goes by the list as it is now)
    const rows = this.rows();
    if (rows !== this.list) this.keys = rowsAt(rows, this.page).map((i) => rows[i].k);
    this.list = rows;
  }

  // ------------------------------------------------------------------ the record
  /** So many seconds were read, in a gap that began at `began`: to the book, the day, the parts, the pages. */
  credit(secs, began) {
    const rec = this.study.rec(this.id);
    const day = dayOf(began);
    rec.secs += secs;
    rec.days[day] = (rec.days[day] || 0) + secs;
    for (const k of this.keys) rec.per[k] = (rec.per[k] || 0) + secs;
    // (The pages kept are pages of the book as it was set when they were looked at. A record that was brought to other
    // pages since has no place for them: then the book, the day and the parts get the seconds, and no page does.)
    const dwell = rec.dwell;
    if (dwell.length === this.fits) for (const p of this.pages) if (p >= 1 && p <= dwell.length) dwell[p - 1] = Math.min(MOST, dwell[p - 1] + secs);
    this.unsaved = true;
  }

  /** The list of the book's parts as it is now (study.js keeps it at hand). */
  rows() {
    const meta = this.app.reader.meta;
    return meta && meta.id === this.id ? this.study.rows(meta) : [];
  }

  /** The page you are at, and the pages that lie open. */
  view() {
    const r = this.app.reader;
    const page = r.pageHere();
    let pages = [page];
    if (!r.solo) {
      const { left, right } = r.spreadPages();
      const pair = [left, right].filter((n) => n);
      if (pair.length) pages = pair;
    }
    // A cover that is on the outside of the book (leaves.js: from above 1) never lies open. It counts as seen with the
    // page behind it, or a list that begins with it could never be read to its end.
    if (r.d && r.d.from > 1 && pages.includes(2)) pages.push(1);
    return { page, pages };
  }

  /** Is that what is kept already? */
  same(view) {
    return view.page === this.page && view.pages.length === this.pages.length && view.pages.every((p, i) => p === this.pages[i]);
  }

  /** Where the reader is now is kept, with the parts the time there goes to: so a gap is counted for the pages and
   *  parts as they were while it ran, also where the book has other pages by the time it closes. */
  look(view = this.view()) {
    const rows = this.rows();
    const keys = rowsAt(rows, view.page).map((i) => rows[i].k);
    const fits = this.study.rec(this.id).dwell.length;
    // (all of it or none: should study.js fail above, what was kept stays as it was and is looked at again next time)
    this.page = view.page;
    this.pages = view.pages;
    this.keys = keys;
    this.list = rows;
    this.fits = fits;
  }

  /** The record has more in it: study.js writes it (touch) and tells the panels that show times (tell). */
  save(id) {
    if (!this.unsaved) return;
    this.unsaved = false;
    this.study.touch(id);
    this.study.tell('time', id);
  }
}
