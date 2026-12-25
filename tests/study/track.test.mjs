// What js/study/track.js promises, put to the test without a browser: a reader, a window, a document and a study of a few
// lines each stand in for the real ones, and time is a number the test moves on by hand.
//
//   node --test "tests/study/*.test.mjs"
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DAYS_KEPT, Tracker, keptDays } from '../../js/study/track.js';
import { dayOf } from '../../js/study/schedule.js';
import { pagesAt } from '../../js/leaves.js';
import * as plan from '../../js/study/plan.js';

const E = (title, page, depth = 0) => ({ title, page, depth });
const OUTLINE = [E('1 Limits', 9), E('1.1 Sequences', 9, 1), E('1.2 Series', 20, 1), E('2 Derivatives', 44), E('2.1 Rules', 46, 1), E('3 Integrals', 80)];
const K = (title) => plan.keyOf(title);
const T0 = new Date(2026, 11, 24, 15, 0, 0).getTime(); // three in the afternoon, by this machine's clock
const TODAY = dayOf(T0);
const MIN = 60000;

/** Something that can be listened to, and made to speak. */
function target(more = {}) {
  const heard = {};
  return Object.assign(
    {
      heard,
      addEventListener(type, f, how) {
        (heard[type] = heard[type] || []).push({ f, how });
      },
      fire(type, more = {}) {
        for (const { f } of heard[type] || []) f({ type, ...more });
      },
    },
    more,
  );
}

const made = [];
afterEach(() => {
  for (const t of made.splice(0)) clearInterval(t.timer);
});

/** An app with one book on its shelf and nothing open: { app, study, track, win, doc, reader, meta, at (ms), go(ms on) }.
 *  The study is a stand-in for js/study/study.js with what the tracker asks of it: loaded, set, rec, fit, rows, touch, tell. */
function world({ pages = 120, from = 1, outline = OUTLINE, text = false, loaded = true, own = [], start = true, layer = false } = {}) {
  const w = { at: T0 };
  const meta = { id: 'b1', pages, outline, ...(text ? { text: {} } : {}) };
  // (as js/reader-view.js: solo, pageHere and js/reader.js: spreadPages have it)
  const reader = {
    isOpen: false,
    phase: null,
    meta: null,
    d: null,
    s: 0,
    side: 0,
    alone: 0,
    both: false,
    get solo() {
      return this.alone > 0 && !this.both && this.phase === 'reading';
    },
    spreadPages(s = this.s) {
      return pagesAt(this.d.from, this.d.pages, s);
    },
    pageHere(s = this.s, side = this.side) {
      const { left, right } = this.spreadPages(s);
      return (this.solo && side ? right || left : left || right) || this.d.pages;
    },
  };
  const told = [];
  const app = { reader, metas: [meta], ui: { reviewing: false } };
  const recs = new Map();
  const study = {
    app,
    loaded,
    set: { idle: 5, recall: true },
    written: [],
    rec(id) {
      if (!recs.has(id)) recs.set(id, { id, v: 1, deep: null, own, done: {}, due: {}, recall: {}, secs: 0, days: {}, per: {}, dwell: new Uint16Array(pages), at: 0 });
      return recs.get(id);
    },
    /** The record, with a place for every page the book has now: each new page takes the seconds of the old page as far
     *  into the book (what study.js does for a book that was set anew). */
    fit(m) {
      const rec = this.rec(m.id);
      const was = rec.dwell;
      if (was.length !== m.pages) rec.dwell = Uint16Array.from({ length: m.pages }, (x, j) => (was.length ? was[Math.floor((j * was.length) / m.pages)] : 0));
      return rec;
    },
    rows(m) {
      return plan.rowsOf(m, this.fit(m));
    },
    touch(id) {
      this.written.push(id);
    },
    tell(kind, id) {
      told.push([kind, id]);
    },
  };
  const win = target();
  const doc = target({ visibilityState: 'visible', els: {}, getElementById(id) {
    return this.els[id] || null;
  } });
  // The review layer of index.html, and a window that lets it be watched (layer: true). show(on) is what
  // js/ui-review.js does to bring the layer up and to take it away; the watchers hear of it as a browser tells them.
  const watchers = [];
  if (layer) {
    doc.els.review = { hidden: true };
    win.MutationObserver = class {
      constructor(f) {
        this.f = f;
        watchers.push(this);
      }
      observe(el, how) {
        this.el = el;
        this.how = how;
      }
    };
  }
  const show = (on) => {
    app.ui.reviewing = on;
    doc.els.review.hidden = !on;
    for (const o of watchers) o.f([], o);
  };
  // (as study.js does once its records are read)
  const track = (study.track = new Tracker(app, study, { win, doc, now: () => w.at }));
  if (start) track.start();
  made.push(track);
  /** The book is taken from the shelf and swings open at spread s; the bar is filled in while it does (js/reader.js: open, opened). */
  const open = (s = 0) => {
    Object.assign(reader, { isOpen: true, phase: 'opening', meta, d: { from, pages: meta.pages }, s });
    track.paged();
    reader.phase = 'reading';
    track.opened();
  };
  /** A leaf is turned: the reader is at spread s, and says so to the bar (js/reader.js: onSpreadChanged → updateBar). */
  const turn = (s, side = reader.side) => {
    reader.s = s;
    reader.side = side;
    track.paged();
  };
  /** The book is shut (js/reader.js: close → ui.setReading(false)); a second and a half later it is on the shelf. */
  const close = () => {
    reader.phase = 'closing';
    track.closed();
  };
  const go = (ms) => {
    w.at += ms;
  };
  /** The pointer goes somewhere else. */
  let x = 100;
  const move = () => win.fire('pointermove', { clientX: (x += 3), clientY: 240 });
  return Object.assign(w, { app, study, track, win, doc, reader, meta, told, open, turn, close, go, move, show, watchers, rec: () => study.rec('b1') });
}
const seconds = (d) => [...d].map((s, i) => [i + 1, s]).filter(([, s]) => s);

describe('what it listens to', () => {
  test('four kinds of touch, on the window, in the capture phase, promising not to stop them', () => {
    const w = world();
    assert.deepEqual(Object.keys(w.win.heard).sort(), ['keydown', 'pagehide', 'pointerdown', 'pointermove', 'wheel']);
    for (const type of ['keydown', 'pointerdown', 'pointermove', 'wheel']) assert.deepEqual(w.win.heard[type].map((l) => l.how), [{ capture: true, passive: true }]);
    assert.deepEqual(Object.keys(w.doc.heard), ['visibilitychange']);
  });

  test('nothing is listened to before start(); a book that lies open by then has its time from there', () => {
    const w = world({ start: false });
    assert.deepEqual([Object.keys(w.win.heard), Object.keys(w.doc.heard)], [[], []]);
    Object.assign(w.reader, { isOpen: true, phase: 'reading', meta: w.meta, d: { from: 1, pages: 120 }, s: 5 });
    assert.equal(w.track.id, null);
    w.track.start();
    assert.equal(w.track.id, 'b1');
    assert.deepEqual(w.track.pages, [10, 11]);
    w.go(9000);
    w.move();
    assert.equal(w.rec().secs, 9);
  });

  test('without a window (the tests of other files) it listens to nothing and still stands', () => {
    const w = world();
    const bare = new Tracker(w.app, w.study, { now: () => w.at });
    assert.equal(bare.win, null);
    bare.start();
    bare.touched();
    bare.paged();
    bare.closed();
    bare.settle();
    assert.equal(bare.id, null);
  });
});

describe('a stretch of reading', () => {
  test('nothing runs on the shelf, nor while the book is still opening; it begins when the book lies open', () => {
    const w = world();
    w.move();
    assert.equal(w.track.id, null);
    Object.assign(w.reader, { isOpen: true, phase: 'opening', meta: w.meta, d: { from: 1, pages: 120 }, s: 5 });
    w.track.paged();
    w.move();
    assert.equal(w.track.id, null);
    w.reader.phase = 'reading';
    w.track.opened();
    assert.equal(w.track.id, 'b1');
    assert.deepEqual([w.track.page, w.track.pages], [10, [10, 11]]);
    assert.equal(w.track.clock.on, true);
  });

  test('the seconds go to the book, the day, the part you are in, and both pages that lie open', () => {
    const w = world();
    w.open(5); // pages 10 and 11, in 1.1 Sequences
    w.go(40000);
    w.move();
    const rec = w.rec();
    assert.equal(rec.secs, 40);
    assert.deepEqual(rec.days, { [TODAY]: 40 });
    assert.deepEqual(rec.per, { [K('1.1 Sequences')]: 40 });
    assert.deepEqual(seconds(rec.dwell), [[10, 40], [11, 40]]);
    assert.deepEqual(plan.secsAll(rec, w.study.rows(w.meta)).slice(0, 2), [40, 40]); // the chapter has what its section has
  });

  test('a new page is a touch: the time up to it belongs to the pages that lay open until then', () => {
    const w = world();
    w.open(5);
    w.go(30000);
    w.turn(10); // pages 20 and 21, in 1.2 Series
    w.go(50000);
    w.win.fire('keydown');
    const rec = w.rec();
    assert.equal(rec.secs, 80);
    assert.deepEqual(rec.per, { [K('1.1 Sequences')]: 30, [K('1.2 Series')]: 50 });
    assert.deepEqual(seconds(rec.dwell), [[10, 30], [11, 30], [20, 50], [21, 50]]);
  });

  test('the bar brought up to date for anything but a new page is no touch', () => {
    const w = world();
    w.open(5);
    w.go(4 * MIN);
    w.track.paged(); // a tool was picked up, a bookmark set, an undo …
    w.go(4 * MIN);
    w.win.fire('pointerdown'); // eight minutes since the book came to lie open: gone away
    assert.equal(w.rec().secs, 60);
  });

  test('one page at a time: that page alone gets the seconds, and the other side of the leaf is another page', () => {
    const w = world();
    w.reader.alone = 1.6;
    w.open(5);
    assert.deepEqual([w.track.page, w.track.pages], [10, [10]]);
    w.go(20000);
    w.turn(5, 1);
    assert.deepEqual([w.track.page, w.track.pages], [11, [11]]);
    w.go(25000);
    w.win.fire('wheel');
    assert.deepEqual(seconds(w.rec().dwell), [[10, 20], [11, 25]]);
  });

  test('front matter: the book and the day get the time, no part does', () => {
    const w = world();
    w.open(1); // pages 2 and 3
    w.go(10000);
    w.move();
    assert.equal(w.rec().secs, 10);
    assert.deepEqual(w.rec().per, {});
    assert.deepEqual(seconds(w.rec().dwell), [[2, 10], [3, 10]]);
  });

  test('a part added by hand gets the time on its pages beside the chapter that has them', () => {
    const w = world({ own: [{ k: 'own:x', title: 'Revision', from: 10, to: 12 }] });
    w.open(5);
    w.go(15000);
    w.move();
    assert.deepEqual(w.rec().per, { 'own:x': 15, [K('1.1 Sequences')]: 15 });
    assert.equal(w.rec().secs, 15);
  });

  test('the last leaf, with a blank back: the last page', () => {
    const w = world({ pages: 121 });
    w.open(61); // nothing on either side
    assert.deepEqual([w.track.page, w.track.pages], [121, [121]]);
    w.turn(60);
    assert.deepEqual([w.track.page, w.track.pages], [120, [120, 121]]);
  });

  test('a cover on the outside of the book never lies open: it is seen with the page behind it', () => {
    const w = world({ from: 3 });
    w.open(0); // page 2 pasted inside the board, page 3 on the first leaf
    assert.deepEqual([w.track.page, w.track.pages], [2, [2, 3, 1]]);
    w.go(25000);
    w.turn(1);
    assert.deepEqual(seconds(w.rec().dwell), [[1, 25], [2, 25], [3, 25]]);
    assert.deepEqual(w.track.pages, [4, 5]);
  });

  test('a page counts no more seconds than it can hold', () => {
    const w = world();
    w.rec().dwell[9] = 65530;
    w.open(5);
    w.go(20000);
    w.move();
    assert.deepEqual(seconds(w.rec().dwell), [[10, 65535], [11, 20]]);
  });
});

describe('what counts as a touch', () => {
  test('a key, the pointer pressed, the wheel, the pointer gone somewhere else', () => {
    const w = world();
    w.open(5);
    for (const fire of [() => w.win.fire('keydown'), () => w.win.fire('pointerdown'), () => w.win.fire('wheel'), () => w.move()]) {
      w.go(4 * MIN);
      fire();
    }
    assert.equal(w.rec().secs, 16 * 60);
  });

  test('a pointer reported where it was already is no touch', () => {
    const w = world();
    w.open(5);
    w.win.fire('pointermove', { clientX: 300, clientY: 200 });
    for (let n = 0; n < 6; n++) {
      w.go(MIN);
      w.win.fire('pointermove', { clientX: 300, clientY: 200 }); // (the page under it changed, it did not move)
    }
    w.win.fire('pointermove', { clientX: 300, clientY: 201 }); // six minutes after the last touch: gone away
    assert.equal(w.rec().secs, 60);
  });

  test('a pointer on the shelf, a key in a closed book: nothing', () => {
    const w = world();
    w.move();
    w.win.fire('keydown');
    w.go(MIN);
    w.move();
    assert.equal(w.track.id, null);
    assert.deepEqual([...w.study.written], []);
  });
});

describe('gaps', () => {
  test('five minutes without a touch count in full, more than that as one minute', () => {
    const w = world();
    w.open(5);
    w.go(5 * MIN);
    w.move();
    assert.equal(w.rec().secs, 300);
    w.go(5 * MIN + 1);
    w.move();
    assert.equal(w.rec().secs, 360);
  });

  test('the setting is looked at whenever a gap is closed', () => {
    const w = world();
    w.study.set.idle = 2;
    w.open(5);
    w.go(3 * MIN);
    w.move();
    assert.equal(w.rec().secs, 60);
    w.study.set.idle = 10;
    w.go(9 * MIN);
    w.move();
    assert.equal(w.rec().secs, 600);
    for (const none of [undefined, 0, -2, NaN, 'x']) {
      w.study.set.idle = none; // (no number of minutes: five then)
      w.go(6 * MIN);
      w.move();
    }
    assert.equal(w.rec().secs, 600 + 5 * 60);
    w.study.set = null;
    w.go(5 * MIN);
    w.move();
    assert.equal(w.rec().secs, 900 + 300);
  });

  test('a gap is counted for the day it began on', () => {
    const w = world();
    w.at = new Date(2026, 11, 25, 3, 58).getTime(); // two minutes before the day turns over
    w.open(5);
    w.go(5 * MIN);
    w.move();
    w.go(2 * MIN);
    w.move();
    assert.deepEqual(w.rec().days, { [TODAY]: 300, [TODAY + 1]: 120 });
  });
});

describe('the record goes to the disk', () => {
  test('every half minute at most while reading, however much is touched', () => {
    const w = world();
    w.open(5);
    for (let n = 0; n < 200; n++) {
      w.go(100);
      w.move();
    }
    assert.equal(w.rec().secs, 20);
    assert.deepEqual(w.study.written, []);
    assert.deepEqual(w.told, []);
    w.go(10000);
    w.track.tick(); // (what the timer calls)
    assert.equal(w.rec().secs, 30);
    assert.deepEqual(w.study.written, ['b1']);
    assert.deepEqual(w.told, [['time', 'b1']]);
  });

  test('nothing touched: the half-minute hands in what is certain of the open gap, a minute of it at most, and then writes no more', () => {
    const w = world();
    w.open(5);
    const each = [];
    for (let n = 0; n < 5; n++) {
      w.go(30000);
      w.track.tick();
      each.push([w.rec().secs, w.study.written.length]);
    }
    assert.deepEqual(each, [[30, 1], [60, 2], [60, 2], [60, 2], [60, 2]]);
    w.go(20000);
    w.move(); // 170 seconds after the book came to lie open: all of them count
    assert.equal(w.rec().secs, 170);
  });

  test('when the book is shut: the open gap by the same rule, and the record at once', () => {
    const w = world();
    w.open(5);
    w.go(4 * MIN);
    w.close();
    assert.equal(w.rec().secs, 240);
    assert.equal(w.track.id, null);
    assert.equal(w.track.clock.on, false);
    assert.deepEqual(w.study.written, ['b1']);
    assert.deepEqual(w.told, [['time', 'b1']]);
    w.move(); // on the way back to the shelf
    w.go(60000);
    w.move();
    assert.equal(w.rec().secs, 240);
    assert.deepEqual(w.study.written, ['b1']);
  });

  test('a book opened and shut within the second: nothing to write', () => {
    const w = world();
    w.open(5);
    w.go(400);
    w.close();
    assert.equal(w.rec().secs, 0);
    assert.deepEqual(w.study.written, []);
  });

  test('when the app is put away: the stretch ends there, and the next touch begins another', () => {
    const w = world();
    w.open(5);
    w.go(50000);
    w.track.settle();
    assert.equal(w.rec().secs, 50);
    assert.deepEqual(w.study.written, ['b1']);
    assert.equal(w.track.id, null);
    w.track.settle(); // (quitting asks twice: the shell, and the pagehide it sends)
    assert.deepEqual([w.rec().secs, w.study.written.length], [50, 1]);
    w.go(30000); // it was not put away after all
    w.move();
    assert.equal(w.track.id, 'b1');
    assert.equal(w.rec().secs, 50);
    w.go(5000);
    w.move();
    assert.equal(w.rec().secs, 55);
  });

  test('settling with no book open, or before anything was read, does nothing', () => {
    const w = world();
    w.track.settle();
    w.open(5);
    w.track.settle();
    assert.deepEqual([w.rec().secs, w.study.written, w.told], [0, [], []]);
  });

  test('keptDays: the days of the last 400, the same object where none is older', () => {
    const days = { 600: 7, 601: 8, 1000: 9, 1001: 1 };
    assert.deepEqual(keptDays(days, 1000), { 601: 8, 1000: 9, 1001: 1 });
    assert.deepEqual(days, { 600: 7, 601: 8, 1000: 9, 1001: 1 });
    const young = { 990: 3 };
    assert.equal(keptDays(young, 1000), young);
    assert.deepEqual(keptDays({ 100: 5, x: 3 }, 1000, 950), { 100: 5 });
    assert.equal(DAYS_KEPT, 400);
  });

  test('days from more than 400 days back are let go when a stretch begins', () => {
    const w = world();
    Object.assign(w.rec().days, { [TODAY - 400]: 9, [TODAY - 399]: 8 });
    w.rec().secs = 17;
    w.open(5);
    assert.deepEqual(w.rec().days, { [TODAY - 399]: 8 });
    assert.equal(w.rec().secs, 17);
    w.close();
    assert.deepEqual(w.study.written, ['b1']);
  });
});

describe('when time does not run', () => {
  test('the page hidden: the stretch ends; seen again, another begins, and the time between is nobody\'s', () => {
    const w = world();
    w.open(5);
    w.go(20000);
    w.doc.visibilityState = 'hidden';
    w.doc.fire('visibilitychange');
    assert.equal(w.rec().secs, 20);
    assert.equal(w.track.id, null);
    assert.deepEqual(w.study.written, ['b1']);
    w.go(2 * MIN);
    w.move(); // (a touch on a hidden page starts nothing)
    assert.equal(w.track.id, null);
    w.doc.visibilityState = 'visible';
    w.doc.fire('visibilitychange');
    assert.equal(w.track.id, 'b1');
    w.go(10000);
    w.move();
    assert.equal(w.rec().secs, 30);
  });

  test('pagehide ends the stretch as well', () => {
    const w = world();
    w.open(5);
    w.go(7000);
    w.win.fire('pagehide');
    assert.equal(w.rec().secs, 7);
    assert.equal(w.track.id, null);
  });

  test('a review over the book: the time stands still while ui.reviewing is true, from the touch that brought it up', () => {
    const w = world();
    w.open(5);
    w.go(10000);
    w.win.fire('pointerdown'); // the press on the button that opens the review: up to here the book was read
    w.app.ui.reviewing = true;
    assert.equal(w.rec().secs, 10);
    w.go(20000);
    w.win.fire('keydown'); // an answer: the stretch ends with the touch before it, these 20 seconds are no reading
    assert.equal(w.track.id, null);
    assert.equal(w.rec().secs, 10);
    assert.deepEqual(w.study.written, ['b1']);
    w.go(3 * MIN);
    w.win.fire('keydown');
    w.track.opened();
    w.track.paged();
    assert.equal(w.track.id, null);
    w.app.ui.reviewing = false;
    w.move(); // back at the book
    assert.equal(w.track.id, 'b1');
    w.go(5000);
    w.move();
    assert.equal(w.rec().secs, 15);
  });

  test('… also where no touch brought it up: the half minute finds it, and counts nothing since the last touch', () => {
    const w = world();
    w.open(5);
    w.go(10000);
    w.move();
    w.app.ui.reviewing = true; // (from the menu bar, say)
    w.go(30000);
    w.track.tick();
    assert.equal(w.track.id, null);
    assert.equal(w.rec().secs, 10);
    // … and what the half minute had handed in before the review came up stays counted
    w.app.ui.reviewing = false;
    w.move();
    w.go(30000);
    w.track.tick();
    assert.equal(w.rec().secs, 40);
    w.app.ui.reviewing = true;
    w.go(30000);
    w.track.tick();
    assert.equal(w.track.id, null);
    assert.equal(w.rec().secs, 40);
  });

  test('… and where ui.reviewing is not there: the layer #review in the page, not hidden, says the same', () => {
    const w = world();
    delete w.app.ui.reviewing;
    w.open(5);
    w.go(8000);
    w.move();
    w.doc.els.review = { hidden: false };
    w.go(3000);
    w.win.fire('keydown');
    assert.equal(w.track.id, null);
    assert.equal(w.rec().secs, 8);
    w.doc.els.review.hidden = true;
    w.move();
    assert.equal(w.track.id, 'b1');
  });

  test('the layer #review is watched: when it comes up with no touch (from the menu bar), the time up to that moment counts and none after', () => {
    const w = world({ layer: true });
    assert.equal(w.watchers.length, 1);
    assert.equal(w.watchers[0].el, w.doc.els.review);
    assert.deepEqual(w.watchers[0].how, { attributes: true, attributeFilter: ['hidden'] });
    w.open(5);
    w.go(40000);
    w.show(true);
    assert.equal(w.track.id, null);
    assert.equal(w.rec().secs, 40);
    assert.deepEqual(w.study.written, ['b1']);
    w.go(60000);
    w.win.fire('keydown');
    w.move();
    assert.equal(w.track.id, null);
    assert.equal(w.rec().secs, 40);
  });

  test('… and when it goes, the time runs again at once, with no touch', () => {
    const w = world({ layer: true });
    w.open(5);
    w.go(5000);
    w.win.fire('pointerdown');
    w.show(true);
    w.go(2 * MIN);
    w.win.fire('keydown'); // Escape
    w.show(false);
    assert.equal(w.track.id, 'b1');
    w.go(4 * MIN); // a page read with the hands off
    w.move();
    assert.equal(w.rec().secs, 5 + 240);
    // on the shelf the layer comes and goes and nothing begins
    w.close();
    w.show(true);
    w.show(false);
    assert.equal(w.track.id, null);
    assert.equal(w.rec().secs, 245);
  });

  test('… a window that cannot watch, a page without the layer: nothing is watched, and the touches still find a review', () => {
    const w = world();
    assert.equal(w.watchers.length, 0);
    const bare = world({ layer: true, start: false });
    delete bare.win.MutationObserver;
    bare.track.start();
    assert.equal(bare.watchers.length, 0);
    bare.open(5);
    bare.go(7000);
    bare.move();
    bare.app.ui.reviewing = true;
    bare.go(9000);
    bare.move();
    assert.equal(bare.track.id, null);
    assert.equal(bare.rec().secs, 7);
  });

  test('the page hidden while a review is up: nothing since the last touch is counted either', () => {
    const w = world();
    w.open(5);
    w.go(6000);
    w.win.fire('pointerdown');
    w.app.ui.reviewing = true;
    w.go(50000);
    w.doc.visibilityState = 'hidden';
    w.doc.fire('visibilitychange');
    assert.equal(w.track.id, null);
    assert.equal(w.rec().secs, 6);
  });

  test('other pages with no word to the bar are noticed at the next half minute', () => {
    const w = world();
    w.open(5);
    w.go(30000);
    w.reader.alone = 1.6; // the window was made narrow: one page now
    w.track.tick();
    assert.deepEqual(seconds(w.rec().dwell), [[10, 30], [11, 30]]);
    assert.deepEqual(w.track.pages, [10]);
    w.go(10000);
    w.move();
    assert.deepEqual(seconds(w.rec().dwell), [[10, 40], [11, 30]]);
  });

  test('the records not read from the disk yet: nothing begins, until a touch finds them there', () => {
    const w = world({ loaded: false });
    w.open(5);
    assert.equal(w.track.id, null);
    w.go(5000);
    w.study.loaded = true;
    w.move();
    assert.equal(w.track.id, 'b1');
    w.go(5000);
    w.move();
    assert.equal(w.rec().secs, 5);
  });

  test('the open book taken off the shelf: it is shut first, so its time has ended before its record goes', () => {
    const w = world();
    w.open(5);
    w.go(10000);
    w.close(); // (js/main.js: removeBook shuts the open book and removes it when it has closed)
    assert.equal(w.track.id, null);
    assert.equal(w.rec().secs, 10);
    w.app.metas.length = 0;
    w.go(2000);
    w.move();
    w.track.tick();
    assert.equal(w.track.id, null);
    assert.deepEqual(w.study.written, ['b1']);
  });
});

describe('a book whose pages are set anew while it lies open', () => {
  test('lying open is told twice with no shutting between: one stretch, nothing counted twice', () => {
    const w = world({ pages: 100, text: true });
    w.open(5);
    w.go(30000);
    w.track.opened();
    assert.equal(w.rec().secs, 30);
    assert.equal(w.track.id, 'b1');
    w.go(10000);
    w.track.opened();
    w.go(5000);
    w.close();
    assert.equal(w.rec().secs, 45);
    assert.deepEqual(seconds(w.rec().dwell), [[10, 45], [11, 45]]);
  });

  test('other pages: what has run goes to the pages as they were, then the record is brought to the new ones', () => {
    const w = world({ pages: 100, text: true });
    w.open(5); // pages 10 and 11 of 100
    w.go(30000);
    // js/main.js: resetNow → js/textbook.js: resetBook puts another outline and another page count into the same meta,
    // then js/reader.js: reopen opens it again where you were; the bar is filled in while the phase is 'opening'
    w.meta.outline = [E('1 Limits', 17), E('1.1 Sequences', 17, 1), E('1.2 Series', 39, 1), E('2 Derivatives', 87)];
    w.meta.pages = 200;
    Object.assign(w.reader, { phase: 'opening', d: { from: 1, pages: 200 }, s: 10 });
    w.track.paged();
    w.reader.phase = 'reading';
    w.track.opened();
    const rec = w.rec();
    assert.equal(rec.secs, 30);
    assert.equal(rec.dwell.length, 200);
    assert.deepEqual(seconds(rec.dwell), [[19, 30], [20, 30], [21, 30], [22, 30]]); // pages 10 and 11 of 100
    assert.deepEqual([w.track.page, w.track.pages], [20, [20, 21]]);
    w.go(10000);
    w.move();
    assert.deepEqual(seconds(rec.dwell), [[19, 30], [20, 40], [21, 40], [22, 30]]);
    assert.deepEqual(rec.per, { [K('1.1 Sequences')]: 40 }); // the same part, by its key, on other pages
  });

  test('the record brought to the new pages by someone else before the book lies open again: the gap goes to no page', () => {
    const w = world({ pages: 100, text: true });
    w.open(5);
    w.go(30000);
    w.meta.pages = 200;
    w.study.rows(w.meta); // (a panel drew the list of chapters meanwhile: study.js made the record fit)
    Object.assign(w.reader, { phase: 'opening', d: { from: 1, pages: 200 }, s: 10 });
    w.reader.phase = 'reading';
    w.track.opened();
    const rec = w.rec();
    assert.deepEqual([rec.secs, rec.days[TODAY], rec.per[K('1.1 Sequences')]], [30, 30, 30]);
    assert.deepEqual(seconds(rec.dwell), []); // pages 10 and 11 of the hundred are no pages of the two hundred
    w.go(10000);
    w.move();
    assert.deepEqual(seconds(rec.dwell), [[20, 10], [21, 10]]);
  });
});

describe('when the counting itself fails', () => {
  /** Run with console.warn caught: → what was warned of, one list of arguments a line. */
  function quietly(what) {
    const warned = [];
    const was = console.warn;
    console.warn = (...a) => warned.push(a);
    try {
      what();
    } finally {
      console.warn = was;
    }
    return warned;
  }
  const fails = () => {
    throw new Error('study.js is not itself');
  };

  test('what the app calls never throws: the book opens, turns its pages and shuts, and the console has a line for each time', () => {
    const w = world();
    const { fit, rows, touch } = w.study;
    // the record cannot be had: no time runs, the book opens all the same
    w.study.fit = fails;
    let warned = quietly(() => assert.doesNotThrow(() => w.open(5)));
    assert.equal(w.track.id, null);
    assert.equal(warned.length, 1);
    assert.match(String(warned[0][0]), /^study: the reading time could not be counted$/);
    assert.match(String(warned[0][1]), /not itself/);
    // … and once it can be had, the next touch finds the book open and the time begins
    w.study.fit = fit;
    w.move();
    assert.equal(w.track.id, 'b1');
    assert.deepEqual(w.track.pages, [10, 11]);
    // the parts cannot be had when a page is turned: the leaf turns all the same
    w.go(10000);
    w.study.rows = fails;
    warned = quietly(() => assert.doesNotThrow(() => w.turn(6)));
    assert.equal(warned.length, 1);
    assert.equal(w.rec().secs, 10); // (the gap was counted before the parts were asked for)
    // the record cannot be handed over when the book is shut: it shuts all the same, and nothing is left running
    w.study.rows = rows;
    w.study.touch = fails;
    w.go(5000);
    warned = quietly(() => assert.doesNotThrow(() => w.close()));
    assert.equal(warned.length, 1);
    assert.equal(w.track.id, null);
    assert.equal(w.rec().secs, 15);
    w.study.touch = touch;
  });

  test('pages and parts are kept together or not at all: after a failure the old ones stand, and are looked at again', () => {
    const w = world();
    w.open(5); // pages 10 and 11, in 1.1 Sequences
    const { rows } = w.study;
    w.study.rows = fails;
    w.go(10000);
    quietly(() => w.turn(10)); // pages 20 and 21, in 1.2 Series: but the parts cannot be had
    assert.deepEqual([w.track.page, w.track.pages, w.track.keys], [10, [10, 11], [K('1.1 Sequences')]]);
    w.study.rows = rows;
    w.go(30000);
    w.track.tick(); // the half minute finds other pages lying open than those kept
    assert.deepEqual([w.track.page, w.track.pages, w.track.keys], [20, [20, 21], [K('1.2 Series')]]);
    w.go(5000);
    w.move();
    assert.equal(w.rec().per[K('1.2 Series')], 5);
    assert.equal(w.rec().secs, 45);
  });

  test('a stretch that cannot be counted is over all the same: nothing is left running, and study.js hears of it', () => {
    const w = world();
    w.open(5);
    w.go(20000);
    const { rec } = w.study;
    w.study.rec = fails;
    assert.throws(() => w.track.settle(), /not itself/); // (study.js catches this and says so: design/core.md 2.2, saveNow)
    assert.equal(w.track.id, null);
    assert.deepEqual([w.track.page, w.track.pages, w.track.keys], [0, [], []]);
    w.study.rec = rec;
    assert.equal(w.rec().secs, 0);
    // the next touch begins anew, and counts from there
    w.move();
    assert.equal(w.track.id, 'b1');
    w.go(7000);
    w.move();
    assert.equal(w.rec().secs, 7);
  });
});
