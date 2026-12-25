// What js/study/db.js promises without a database: the shapes, pages that changed, reading time, which cards are asked
// and which grades count, the turn of the day, and how it all goes into a backup and comes back.
//
//   node --test "tests/study/*.test.mjs"
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dayOf, newSched, review } from '../../js/study/schedule.js';
import * as db from '../../js/study/db.js';

const DAY = 86400000;
const HOUR = 3600000;
const D = (iso) => Date.parse(`${iso}T00:00:00Z`) / DAY;
const TODAY = D('2026-12-24');

/** x, and everything in it, made unchangeable: whoever writes to it now throws. (Typed arrays cannot be frozen: left.) */
function frozen(x) {
  if (x && typeof x === 'object' && !ArrayBuffer.isView(x)) {
    Object.values(x).forEach(frozen);
    Object.freeze(x);
  }
  return x;
}
const rec = (id, more = {}) => ({ ...db.newRec(id), ...more });
const card = (id, book, more = {}) => db.cleanCard({ id, book, page: 3, made: (TODAY - 5) * DAY + 12 * HOUR, day: TODAY - 5, front: { t: 'front' }, back: { t: 'back' }, ...more });

// ------------------------------------------------------------------ shapes
describe('shapes', () => {
  test('a new record has everything, and nothing in it', () => {
    const r = db.newRec('b1');
    assert.deepEqual({ ...r, dwell: [...r.dwell] }, { id: 'b1', v: 1, deep: null, own: [], done: {}, due: {}, hand: {}, recall: {}, secs: 0, days: {}, per: {}, dwell: [], at: 0 });
    assert.ok(r.dwell instanceof Uint16Array);
    assert.equal(db.emptyRec(r), true);
  });

  test('cleanRec keeps what is right and drops what is not', () => {
    const r = db.cleanRec({
      id: 'b1',
      deep: 5,
      own: [{ k: 'own:a', title: 'Set 1', from: 4, to: 9 }, { k: 'x', title: 'no', from: 1, to: 2 }, { k: 'own:a', title: 'twice', from: 1, to: 2 }, { k: 'own:b', title: 7, from: 12.4, to: 3 }, { k: 'own:c', from: 'x', to: 2 }],
      done: { 'o:1.0': 20800, bad: 'x' },
      due: { 'o:2.0': 20820, bad: null },
      recall: { 'o:1.0': { t0: 20800, step: 1, due: 20807, done: false }, gone: { t0: 20790, step: 3, due: 99, done: true }, bad: { t0: 'x' }, worse: { t0: 1, step: 0, due: null, done: false } },
      days: { 20800: 600, 20801: 'x' },
      per: { 'o:1.0': 600 },
      dwell: [0, 30, 70000, -3, 'x', 12.6],
      at: 5,
    });
    assert.equal(r.deep, null);
    assert.deepEqual(r.own, [{ k: 'own:a', title: 'Set 1', from: 4, to: 9 }, { k: 'own:b', title: '7', from: 12, to: 12 }]);
    assert.deepEqual(r.done, { 'o:1.0': 20800 });
    assert.deepEqual(r.due, { 'o:2.0': 20820 });
    assert.deepEqual(r.recall, { 'o:1.0': { t0: 20800, step: 1, due: 20807, done: false }, gone: { t0: 20790, step: 3, due: null, done: true } });
    assert.deepEqual(r.days, { 20800: 600 });
    assert.equal(r.secs, 600); // (none was given: the days summed)
    assert.ok(r.dwell instanceof Uint16Array);
    assert.deepEqual([...r.dwell], [0, 30, 65535, 0, 0, 13]);
    assert.equal(r.at, 5);
    assert.equal(db.emptyRec(r), false);
  });

  test('days set by hand: only of dates there are; in a record of version 1.0 those of the parts of your own', () => {
    const own = [{ k: 'own:a', title: 'Set 1', from: 4, to: 9 }];
    const due = { 'own:a': 20820, 'o:1.0': 20821, 'o:2.0': 20822 };
    assert.deepEqual(db.cleanRec({ id: 'b1', own, due, hand: { 'o:2.0': 1, 'o:9.0': 1, 'o:1.0': 'x' } }).hand, { 'o:2.0': 1 });
    assert.deepEqual(db.cleanRec({ id: 'b1', own, due, hand: {} }).hand, {});
    assert.deepEqual(db.cleanRec({ id: 'b1', own, due }).hand, { 'own:a': 2 }); // (study.js, fit, decides)
    assert.deepEqual(db.cleanRec({ id: 'b1', own, due, hand: { 'own:a': 2 } }).hand, { 'own:a': 2 });
    assert.deepEqual(db.cleanRec({ id: 'b1', own, due: {} }).hand, {});
  });

  test('pages as they were typed stay with a part, if they are two names', () => {
    const own = (typed) => db.cleanRec({ id: 'b1', own: [{ k: 'own:a', title: 'Set 1', from: 4, to: 9, typed }] }).own[0].typed;
    assert.deepEqual(own(['214', '239']), ['214', '239']);
    assert.deepEqual(own(['214', '']), ['214', '']);
    for (const x of [undefined, 'a', ['214'], ['', '239'], [214, 239], ['1', '2', '3'], ['x'.repeat(50), '1']]) assert.equal(own(x), undefined);
    // (a book set anew: the part goes with its words, not by numbers)
    const moved = db.ownMoved({ k: 'own:a', title: 'Set 1', from: 4, to: 9, typed: ['4', '9'] }, (page) => ({ page: page + 1, at: [page, 0] }));
    assert.deepEqual(moved, { k: 'own:a', title: 'Set 1', from: 5, to: 10, at: [[4, 0], [9, 0]] });
  });

  test('cleanRec takes a typed array as it is, and gives a new record each time', () => {
    const dwell = new Uint16Array([1, 2, 3]);
    const x = { id: 'b1', dwell, secs: 9 };
    const r = db.cleanRec(x);
    assert.equal(r.dwell, dwell);
    assert.notEqual(r, x);
    assert.equal(r.secs, 9);
  });

  test('what is no record is null', () => {
    for (const x of [null, undefined, 3, 'b1', [], {}, { id: '' }, { id: 7 }]) assert.equal(db.cleanRec(x), null);
  });

  test('a record with only a depth, or only a date, is not empty', () => {
    assert.equal(db.emptyRec(rec('b', { deep: 0 })), false);
    assert.equal(db.emptyRec(rec('b', { due: { k: 1 } })), false);
    assert.equal(db.emptyRec(rec('b', { dwell: new Uint16Array(40) })), true);
  });

  test('cleanCard: a card never rated', () => {
    const c = db.cleanCard({ id: 'c1', book: 'b1', page: 12.2, made: 1000, front: { t: 'q', pic: 1 }, back: null, box: [0, 0, 1], log: [[1, 3], 'x', [2]], off: 'yes' });
    assert.deepEqual(c, { id: 'c1', book: 'b1', page: 12, made: 1000, day: dayOf(1000), front: { t: 'q', pic: false }, back: { t: '', pic: false }, box: null, sched: newSched(), log: [[1, 3]], off: false });
  });

  test('cleanCard: a rated card keeps its schedule, and the last 40 of its log', () => {
    const sched = review(newSched(), 3, TODAY - 2);
    const log = Array.from({ length: 50 }, (_, i) => [TODAY - 50 + i, 3]);
    const c = db.cleanCard({ id: 'c1', book: 'b1', page: 1, made: 5, day: 7, front: { t: 'a', pic: true }, back: { t: 'b' }, box: [0.1, 0.2, 0.3, 0.4], sched, log, off: true });
    assert.deepEqual(c.sched, sched);
    assert.equal(c.log.length, 40);
    assert.deepEqual(c.log[39], [TODAY - 1, 3]);
    assert.equal(c.day, 7);
    assert.deepEqual(c.box, [0.1, 0.2, 0.3, 0.4]);
    assert.equal(c.front.pic, true);
    assert.equal(c.off, true);
  });

  test('cleanCard: half a schedule is none', () => {
    assert.deepEqual(db.cleanCard({ id: 'c', book: 'b', sched: { s: 3, reps: 2, last: 5, due: null } }).sched, newSched());
    assert.equal(db.cleanCard({ id: 'c', book: 'b', sched: { s: 3, sf: 2, d: 5, reps: 0, lapses: 0, last: 5, due: 9 } }).sched.reps, 1);
  });

  test('what is no card is null', () => {
    for (const x of [null, 3, [], {}, { id: 'c' }, { id: 'c', book: '' }, { book: 'b' }]) assert.equal(db.cleanCard(x), null);
  });

  test('blankCard: neither words nor a picture on either side', () => {
    assert.equal(db.blankCard(card('c', 'b', { front: { t: '  ' }, back: { t: '' } })), true);
    assert.equal(db.blankCard(card('c', 'b', { front: { t: '' }, back: { t: 'x' } })), false);
    assert.equal(db.blankCard(card('c', 'b', { front: { t: '', pic: true }, back: { t: '' } })), false);
  });

  test('cleanSet: the settings, whatever was kept', () => {
    assert.deepEqual(db.cleanSet(null), { idle: 5, recall: true });
    assert.deepEqual(db.cleanSet('x'), { idle: 5, recall: true });
    assert.deepEqual(db.cleanSet({ idle: 7, recall: 0 }), { idle: 5, recall: true });
    assert.deepEqual(db.cleanSet({ idle: 10, recall: false, more: 1 }), { idle: 10, recall: false });
    assert.deepEqual(db.cleanSet({ idle: 2 }), { idle: 2, recall: true });
  });

  test('newId: the letter, and never the same twice', () => {
    const a = db.newId('c');
    assert.match(a, /^c[0-9a-z]{9,}$/);
    assert.notEqual(a, db.newId('c'));
  });
});

// ------------------------------------------------------------------ pages that changed
describe('pages that changed', () => {
  test('fitDwell gives the same array when it fits', () => {
    const d = new Uint16Array(5);
    assert.equal(db.fitDwell(d, 5), d);
  });

  test('fitDwell fills an empty one with noughts', () => {
    assert.deepEqual([...db.fitDwell(new Uint16Array(0), 4)], [0, 0, 0, 0]);
    assert.deepEqual([...db.fitDwell(null, 2)], [0, 0]);
    assert.equal(db.fitDwell(new Uint16Array(3), 0).length, 0);
  });

  test('fitDwell spreads the seconds over more pages, and over fewer', () => {
    assert.deepEqual([...db.fitDwell(Uint16Array.of(10, 20, 30, 40), 8)], [10, 10, 20, 20, 30, 30, 40, 40]);
    assert.deepEqual([...db.fitDwell(Uint16Array.of(1, 2, 3, 4, 5, 6, 7, 8), 4)], [1, 3, 5, 7]);
    assert.deepEqual([...db.fitDwell(Uint16Array.of(5, 6, 7), 2)], [5, 6]);
  });

  test('as much of the book counts as seen after it was set anew', () => {
    const d = new Uint16Array(24);
    d.fill(30, 0, 12);
    assert.equal(db.seenPages(d), 12);
    assert.equal(db.seenPages(db.fitDwell(d, 48)), 24);
    assert.equal(db.seenPages(db.fitDwell(d, 20)), 10);
  });

  test('movedRange: the same share of the book', () => {
    assert.deepEqual(db.movedRange(1, 1, 24, 48), [1, 2]);
    assert.deepEqual(db.movedRange(13, 24, 24, 48), [25, 48]);
    assert.deepEqual(db.movedRange(25, 48, 48, 24), [13, 24]);
    assert.deepEqual(db.movedRange(2, 2, 48, 24), [1, 1]);
    assert.deepEqual(db.movedRange(40, 52, 100, 150), [59, 78]);
    assert.deepEqual(db.movedRange(90, 100, 100, 10), [9, 10]);
  });

  test('refit: a record that was never fitted gets its pages, and its own parts are held within the book', () => {
    const r = rec('b', { own: [{ k: 'own:a', title: 'x', from: 5, to: 500 }, { k: 'own:b', title: 'y', from: 300, to: 400 }] });
    assert.equal(db.refit(r, 100), true);
    assert.equal(r.dwell.length, 100);
    assert.deepEqual(r.own.map((o) => [o.from, o.to]), [[5, 100], [100, 100]]);
    assert.equal(db.refit(r, 100), false);
  });

  test('refit: another page count moves the own parts and spreads the seconds', () => {
    const r = rec('b', { own: [{ k: 'own:a', title: 'x', from: 11, to: 20 }], dwell: Uint16Array.from({ length: 100 }, (_, i) => i) });
    assert.equal(db.refit(r, 50), true);
    assert.deepEqual(r.own[0], { k: 'own:a', title: 'x', from: 6, to: 10 });
    assert.equal(r.dwell.length, 50);
    assert.equal(r.dwell[10], 20);
  });
});

// ------------------------------------------------------------------ reading time
describe('reading time', () => {
  const recs = [rec('a', { secs: 900, days: { [TODAY - 1]: 600, [TODAY]: 300 } }), rec('b', { secs: 120, days: { [TODAY]: 120 } }), rec('c')];

  test('secsOn: one day, all books', () => {
    assert.equal(db.secsOn(recs, TODAY), 420);
    assert.equal(db.secsOn(recs, TODAY - 1), 600);
    assert.equal(db.secsOn(recs, TODAY - 2), 0);
    assert.equal(db.secsOn(new Map(recs.map((r) => [r.id, r])).values(), TODAY), 420);
  });

  test('secsBetween counts both ends', () => {
    assert.equal(db.secsBetween(recs, TODAY - 1, TODAY), 1020);
    assert.equal(db.secsBetween(recs, TODAY, TODAY), 420);
    assert.equal(db.secsBetween(recs, TODAY - 9, TODAY - 2), 0);
  });

  test('seenPages: twenty seconds and more', () => {
    assert.equal(db.seenPages(Uint16Array.of(0, 19, 20, 21, 65535)), 3);
  });

  const seen = (n, pages = 40) => {
    const d = new Uint16Array(pages);
    d.fill(60, 0, n);
    return d;
  };
  test('paceOf: the book’s own seconds by its seen pages', () => {
    assert.equal(db.paceOf([rec('a', { secs: 600, dwell: seen(10) }), rec('b', { secs: 9000, dwell: seen(10) })], 'a'), 60);
  });

  test('paceOf: fewer than eight seen pages, then all books that have enough', () => {
    const all = [rec('a', { secs: 700, dwell: seen(7) }), rec('b', { secs: 1000, dwell: seen(10) }), rec('c', { secs: 3000, dwell: seen(10) }), rec('d', { secs: 99999, dwell: seen(2) })];
    assert.equal(db.paceOf(all, 'a'), 200);
    assert.equal(db.paceOf(all, 'nobody'), 200);
    assert.equal(db.paceOf(all, 'b'), 100);
  });

  test('paceOf: nothing known, 150 seconds a page', () => {
    assert.equal(db.paceOf([], 'a'), 150);
    assert.equal(db.paceOf([rec('a', { secs: 700, dwell: seen(7) })], 'a'), 150);
    assert.equal(db.paceOf([rec('a', { secs: 0, dwell: seen(20) })], 'a'), 150);
  });
});

// ------------------------------------------------------------------ cards
describe('cards', () => {
  test('a new card is not in the review on the day it was made, and is from the next', () => {
    const c = card('c', 'b', { day: TODAY });
    assert.equal(db.inReview(c, TODAY), false);
    assert.equal(db.inReview(c, TODAY + 1), true);
    assert.equal(db.inReview(c, TODAY + 30), true);
  });

  test('a rated card is in the review from the day it is due', () => {
    const c = card('c', 'b', { sched: { ...review(newSched(), 3, TODAY), due: TODAY + 3 } });
    assert.equal(db.inReview(c, TODAY + 2), false);
    assert.equal(db.inReview(c, TODAY + 3), true);
    assert.equal(db.inReview(c, TODAY + 10), true);
  });

  test('a card put aside is never in the review', () => {
    assert.equal(db.inReview(card('c', 'b', { off: true }), TODAY + 1), false);
    assert.equal(db.inReview(card('c', 'b', { off: true, sched: review(newSched(), 1, TODAY) }), TODAY), false);
  });

  test('canRecord: new or due, nothing else', () => {
    assert.equal(db.canRecord(card('c', 'b', { day: TODAY }), TODAY), true);
    const rated = card('c', 'b', { sched: { ...review(newSched(), 3, TODAY), due: TODAY + 3 } });
    assert.equal(db.canRecord(rated, TODAY), false);
    assert.equal(db.canRecord(rated, TODAY + 2), false);
    assert.equal(db.canRecord(rated, TODAY + 3), true);
  });

  test('graded: a grade on a new card counts, on the day it was made too', () => {
    const c = frozen(card('c', 'b', { day: TODAY }));
    const got = db.graded(c, 3, TODAY);
    assert.deepEqual(got.sched, review(newSched(), 3, TODAY));
    assert.equal(got.sched.reps, 1);
    assert.equal(got.sched.last, TODAY);
    assert.ok(got.sched.due > TODAY);
    assert.deepEqual(got.log, [[TODAY, 3]]);
    assert.deepEqual(c.log, []); // (the card that was handed in is as it was)
  });

  test('graded: Again comes back the same day, and the next grade counts again', () => {
    const c = card('c', 'b');
    const again = db.graded(c, 1, TODAY);
    assert.equal(again.sched.due, TODAY);
    const then = db.graded({ ...c, ...again }, 3, TODAY);
    assert.equal(then.sched.reps, 2);
    assert.deepEqual(then.log, [[TODAY, 1], [TODAY, 3]]);
    assert.ok(then.sched.due > TODAY);
  });

  test('graded: a card that is neither new nor due was practice', () => {
    const c = card('c', 'b');
    const rated = { ...c, ...db.graded(c, 3, TODAY) };
    assert.equal(db.graded(rated, 4, TODAY), null);
    assert.equal(db.graded(rated, 1, rated.sched.due - 1), null);
    assert.notEqual(db.graded(rated, 2, rated.sched.due), null);
  });

  test('graded: a grade that is none counts for nothing', () => {
    for (const g of [0, 5, 2.5, '3', NaN, null, undefined]) assert.equal(db.graded(card('c', 'b'), g, TODAY), null);
  });

  test('graded: the log keeps its last 40', () => {
    const log = Array.from({ length: 40 }, (_, i) => [TODAY - 40 + i, 3]);
    const got = db.graded({ ...card('c', 'b'), log }, 2, TODAY);
    assert.equal(got.log.length, 40);
    assert.deepEqual(got.log[0], [TODAY - 39, 3]);
    assert.deepEqual(got.log[39], [TODAY, 2]);
  });
});

describe('what a sitting is made of', () => {
  const rated = (id, book, due, more = {}) => card(id, book, { sched: { ...review(newSched(), 3, TODAY - 9), due }, ...more });
  const cards = [card('new-old', 'a'), card('new-today', 'a', { day: TODAY }), rated('due', 'a', TODAY), rated('later', 'a', TODAY + 1), rated('aside', 'a', TODAY - 3, { off: true }), rated('other', 'b', TODAY - 1), rated('gone', 'z', TODAY - 1)];
  const ids = (list) => list.map((c) => c.id);

  test('reviewPool: the day’s review, over the books asked for', () => {
    assert.deepEqual(ids(db.reviewPool(cards, new Set(['a', 'b']), TODAY)), ['new-old', 'due', 'other']);
    assert.deepEqual(ids(db.reviewPool(cards, new Set(['b']), TODAY)), ['other']);
    assert.deepEqual(ids(db.reviewPool(cards, new Set(), TODAY)), []);
  });

  test('reviewPool: a drill takes every card but the ones put aside', () => {
    assert.deepEqual(ids(db.reviewPool(cards, new Set(['a']), TODAY, true)), ['new-old', 'new-today', 'due', 'later']);
  });

  test('reviewPool: the cards themselves, not copies', () => {
    assert.equal(db.reviewPool(cards, new Set(['b']), TODAY)[0], cards[5]);
  });
});

// ------------------------------------------------------------------ parts: read by, and told back
describe('parts: read by, and told back', () => {
  // a chapter with two sections, and a part added by hand; plan.js's rows, as far as these functions look at them
  const rows = [{ k: 'ch' }, { k: 's1' }, { k: 's2' }, { k: 'own:x' }];
  const kids = { ch: ['s1', 's2'] };
  const doneIn = (r) => (i) => rows[i].k in r.done || (kids[rows[i].k] || []).every((k) => k in r.done) && !!kids[rows[i].k];

  test('partsDueOf: late, soon, and neither', () => {
    const r = rec('b', { due: { ch: TODAY - 2, s1: TODAY, s2: TODAY + 7, 'own:x': TODAY + 8, hidden: TODAY - 5 } });
    assert.deepEqual(db.partsDueOf(r, rows, doneIn(r), TODAY), [{ row: rows[0], day: TODAY - 2, late: true }, { row: rows[1], day: TODAY, late: false }, { row: rows[2], day: TODAY + 7, late: false }]);
  });

  test('partsDueOf: a part that is read is not due, whatever its date', () => {
    const r = rec('b', { due: { ch: TODAY - 2, s1: TODAY - 2, s2: TODAY - 2 }, done: { s1: TODAY - 3, s2: TODAY - 3 } });
    assert.deepEqual(db.partsDueOf(r, rows, doneIn(r), TODAY), []);
  });

  test('recallsDueOf: due by today, and its part still read', () => {
    const state = (due, more = {}) => ({ t0: TODAY - 9, step: 0, due, done: false, ...more });
    const r = rec('b', { done: { s1: 1, 'own:x': 1 }, recall: { s1: state(TODAY), s2: state(TODAY - 1), 'own:x': state(TODAY + 1), ch: state(null, { step: 3, done: true }), hidden: state(TODAY - 4) } });
    assert.deepEqual(db.recallsDueOf(r, rows, doneIn(r), TODAY), [{ row: rows[1], state: r.recall.s1 }]);
    assert.deepEqual(db.recallsDueOf(r, rows, doneIn(r), TODAY + 1).map((x) => x.row.k), ['s1', 'own:x']);
  });

  test('followTick: the part ticked by hand is asked for from two days on, the ones ticked along with it are not', () => {
    const r = rec('b', { done: { ch: TODAY, s1: TODAY, s2: TODAY } });
    db.followTick(r, rows, doneIn(r), 'ch', true, TODAY, true);
    assert.deepEqual(r.recall, { ch: { t0: TODAY, step: 0, due: TODAY + 2, done: false } });
  });

  test('followTick: with recall switched off nothing is started, and what was there for the part is gone', () => {
    const r = rec('b', { done: { s1: TODAY }, recall: { s1: { t0: 1, step: 3, due: null, done: true }, s2: { t0: 5, step: 0, due: 7, done: false } } });
    db.followTick(r, rows, doneIn(r), 's1', true, TODAY, false);
    assert.deepEqual(Object.keys(r.recall), ['s2']);
  });

  test('followTick: a tick taken off takes the recall of every part that is no longer read, and no other', () => {
    const state = { t0: TODAY - 9, step: 1, due: TODAY - 2, done: false };
    // s2 was unticked: the chapter is no longer read either; s1 and the part added by hand still are
    const r = rec('b', { done: { s1: 1, 'own:x': 1 }, recall: { ch: { ...state }, s1: { ...state }, s2: { ...state }, 'own:x': { ...state }, hidden: { ...state } } });
    db.followTick(r, rows, doneIn(r), 's2', false, TODAY, true);
    assert.deepEqual(Object.keys(r.recall).sort(), ['hidden', 'own:x', 's1']);
  });
});

// ------------------------------------------------------------------ the day, questions, outlines
describe('the turn of the day', () => {
  test('nextTurn is the instant dayOf moves on', () => {
    const start = Date.parse('2026-01-01T00:00:00Z');
    for (let i = 0; i < 4000; i++) {
      const ms = start + i * 7919 * 1000 + i; // (every two hours and a bit, through the whole year)
      const turn = db.nextTurn(ms);
      assert.ok(turn > ms && turn - ms <= 25 * HOUR, `within a day of ${new Date(ms).toISOString()}`);
      assert.equal(dayOf(turn - 1), dayOf(ms));
      assert.equal(dayOf(turn), dayOf(ms) + 1);
    }
  });

  test('… also where and when the clocks change', () => {
    // (each zone in a node of its own, started with TZ already set: schedule.test.mjs says why)
    const lib = new URL('../../js/study/', import.meta.url).href;
    const code = `
      const { dayOf } = await import(${JSON.stringify(lib + 'schedule.js')});
      const { nextTurn } = await import(${JSON.stringify(lib + 'db.js')});
      let bad = 0;
      for (let ms = Date.parse('2026-03-01T00:00:00Z'); ms < Date.parse('2026-11-15T00:00:00Z'); ms += 1789000) {
        const turn = nextTurn(ms);
        if (!(turn > ms) || turn - ms > 25 * 3600000 || dayOf(turn - 1) !== dayOf(ms) || dayOf(turn) !== dayOf(ms) + 1) bad++;
      }
      console.log(bad);`;
    for (const TZ of ['Europe/Berlin', 'America/New_York', 'Australia/Lord_Howe', 'Asia/Kolkata', 'Pacific/Apia', 'America/Sao_Paulo', 'UTC']) {
      const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ }, encoding: 'utf8' });
      assert.equal(run.stdout.trim(), '0', `${TZ}: ${run.stderr}`);
    }
  });
});

describe('questions and outlines', () => {
  test('openAsk: a note that asks, has words, and is not answered', () => {
    assert.equal(db.openAsk({ ask: true, t: 'Why?' }), true);
    assert.equal(db.openAsk({ ask: true, t: 'Why?', answered: TODAY }), false);
    assert.equal(db.openAsk({ ask: true, t: '' }), false);
    assert.equal(db.openAsk({ t: 'Why?' }), false);
    assert.equal(db.openAsk(null), false);
  });

  test('countAsks: over all the books, with or without notes', () => {
    assert.equal(db.countAsks([{ notes: [{ ask: true, t: 'a' }, { ask: true, t: 'b', answered: 3 }, { t: 'c' }] }, {}, { notes: [] }, { notes: [{ ask: true, t: 'd' }] }]), 2);
    assert.equal(db.countAsks([]), 0);
  });

  test('sameOutline: the same entries, in whatever array', () => {
    const a = [{ title: 'One', page: 1, depth: 0 }, { title: 'Two', page: 9, depth: 1 }];
    assert.equal(db.sameOutline(a, a), true);
    assert.equal(db.sameOutline(a, a.map((o) => ({ ...o }))), true);
    assert.equal(db.sameOutline(undefined, undefined), true);
    assert.equal(db.sameOutline(a, a.slice(0, 1)), false);
    assert.equal(db.sameOutline(a, [a[0], { ...a[1], title: 'Too' }]), false);
    assert.equal(db.sameOutline(a, [a[0], { ...a[1], page: 10 }]), false);
    assert.equal(db.sameOutline(a, [a[0], { ...a[1], depth: 0 }]), false);
    assert.equal(db.sameOutline(a, undefined), false);
  });
});

// ------------------------------------------------------------------ into a backup, and back
describe('into a backup', () => {
  const png = new Blob(['p'], { type: 'image/png' });
  const jpg = new Blob(['j'], { type: 'image/jpeg' });
  const all = () => ({
    recs: [rec('b1', { secs: 60, days: { [TODAY]: 60 }, dwell: Uint16Array.of(0, 60, 0) }), rec('b2'), rec('b3', { done: { k: 1 } })],
    cards: [card('c1', 'b1', { front: { t: '', pic: true } }), card('c3', 'b3'), card('c4', 'b1')],
    pics: [{ id: 'c1:f', card: 'c1', blob: png, w: 400, h: 300 }, { id: 'c3:b', card: 'c3', blob: jpg, w: 1, h: 1 }, { id: 'c9:f', card: 'c9', blob: png, w: 1, h: 1 }],
  });

  test('picFile: where a picture lies in the ZIP', () => {
    assert.equal(db.picFile('c1', 'f', 'image/png'), 'cards/c1-f.png');
    assert.equal(db.picFile('c1', 'b', 'image/jpeg'), 'cards/c1-b.jpg');
    assert.equal(db.picFile('c1', 'b', 'image/webp'), 'cards/c1-b.webp');
    assert.equal(db.picFile('a/b:c', 'b', ''), 'cards/a_b_c-b.png');
  });

  test('picType: only the kinds of picture this app makes', () => {
    assert.equal(db.picType('image/jpeg'), 'image/jpeg');
    assert.equal(db.picType('text/html'), 'image/png');
    assert.equal(db.picType(undefined), 'image/png');
  });

  test('packStudy: only what belongs to the books asked for, and no empty record', () => {
    const { json, files } = db.packStudy(all(), ['b1', 'b2']);
    assert.equal(json.v, 1);
    assert.deepEqual(json.books.map((r) => r.id), ['b1']);
    assert.deepEqual(json.books[0].dwell, [0, 60, 0]);
    assert.deepEqual(json.cards.map((c) => c.id), ['c1', 'c4']);
    assert.deepEqual(json.pics, [{ id: 'c1:f', card: 'c1', w: 400, h: 300, type: 'image/png', file: 'cards/c1-f.png' }]);
    assert.deepEqual(files.map(({ name, blob, card }) => ({ name, blob, card })), [{ name: 'cards/c1-f.png', blob: png, card: true }]);
  });

  test('packStudy: nothing asked for, nothing given', () => {
    const { json, files } = db.packStudy(all(), []);
    assert.deepEqual([json.books, json.cards, json.pics, files], [[], [], [], []]);
  });

  test('what was packed comes back the same through JSON', () => {
    const before = all();
    const back = db.readStudy(JSON.stringify(db.packStudy(before, ['b1', 'b3']).json));
    assert.deepEqual(back.recs.map((r) => r.id), ['b1', 'b3']);
    assert.ok(back.recs[0].dwell instanceof Uint16Array);
    assert.deepEqual(back.recs[0], before.recs[0]);
    assert.deepEqual(back.cards, before.cards);
    assert.equal(back.pics.length, 2);
  });

  test('readStudy: what is no study.json is null, and rubbish in one is dropped', () => {
    assert.equal(db.readStudy('not json'), null);
    assert.equal(db.readStudy('[1,2]'), null);
    assert.equal(db.readStudy('null'), null);
    assert.deepEqual(db.readStudy('{}'), { recs: [], cards: [], pics: [] });
    const back = db.readStudy(JSON.stringify({ v: 9, books: [{ id: 'b1' }, 7, { nothing: 1 }], cards: [{ id: 'c1', book: 'b1' }, { id: 'c2' }], pics: [{ id: 'c1:f', card: 'c1', file: 'cards/c1-f.png' }, { id: 'x' }, null] }));
    assert.deepEqual(back.recs.map((r) => r.id), ['b1']);
    assert.deepEqual(back.cards.map((c) => c.id), ['c1']);
    assert.equal(back.pics.length, 1);
  });
});

describe('a record joined to another copy’s', () => {
  const mine = () =>
    rec('here', {
      deep: 1,
      own: [{ k: 'own:a', title: 'Mine', from: 1, to: 4 }],
      done: { x: 100, y: 90 },
      due: { p: 200 },
      recall: { x: { t0: 100, step: 1, due: 107, done: false } },
      secs: 500,
      days: { 100: 300, 101: 200 },
      per: { x: 300, y: 200 },
      dwell: Uint16Array.of(30, 0, 10, 0, 0, 0, 0, 0),
      at: 50,
    });
  const theirs = () =>
    rec('there', {
      deep: 3,
      own: [{ k: 'own:a', title: 'Theirs', from: 2, to: 3 }, { k: 'own:b', title: 'Extra', from: 5, to: 8 }],
      done: { x: 95, z: 110 },
      due: { p: 150, q: 160 },
      recall: { x: { t0: 95, step: 0, due: 97, done: false }, z: { t0: 110, step: 0, due: 112, done: false } },
      secs: 700,
      days: { 100: 100, 101: 250, 102: 350 },
      per: { x: 100, z: 600 },
      dwell: Uint16Array.of(5, 40, 20, 0, 0, 0, 0, 9),
      at: 70,
    });

  test('ticks: in either, on the earlier day', () => {
    assert.deepEqual(db.mergeRec(mine(), theirs(), 8).done, { x: 95, y: 90, z: 110 });
  });

  test('dates and recalls: the ones here, and the others’ where there are none here', () => {
    const m = db.mergeRec(mine(), theirs(), 8);
    assert.deepEqual(m.due, { p: 200, q: 160 });
    // (whether it was set by hand goes with the date that counts)
    const by = (a, b) => db.mergeRec({ ...mine(), hand: a }, { ...theirs(), hand: b }, 8).hand;
    assert.deepEqual(by({}, { p: 1, q: 1 }), { q: 1 });
    assert.deepEqual(by({ p: 1 }, {}), { p: 1 });
    assert.deepEqual(by({ p: 2 }, { q: 2 }), { p: 2, q: 2 });
    assert.deepEqual(m.recall, { x: { t0: 100, step: 1, due: 107, done: false }, z: { t0: 110, step: 0, due: 112, done: false } });
  });

  test('one recall in both: the one gone on with later, and one ticked anew since begins anew', () => {
    const of = (recall) => ({ ...mine(), recall: { x: recall } });
    const one = (a, b) => db.mergeRec(of(a), of(b), 8).recall.x;
    const begun = { t0: 100, step: 0, due: 102, done: false };
    const once = { t0: 100, step: 1, due: 107, done: false };
    const over = { t0: 100, step: 1, due: null, done: true }; // (“Never ask about it again”)
    const anew = { t0: 120, step: 0, due: 122, done: false };
    for (const [older, newer] of [[begun, once], [once, over], [once, anew], [over, anew], [once, { ...once, due: 109 }]]) {
      assert.deepEqual(one(older, newer), newer);
      assert.deepEqual(one(newer, older), newer);
    }
  });

  test('seconds: day by day and part by part the larger, and the total summed anew', () => {
    const m = db.mergeRec(mine(), theirs(), 8);
    assert.deepEqual(m.days, { 100: 300, 101: 250, 102: 350 });
    assert.equal(m.secs, 900);
    assert.deepEqual(m.per, { x: 300, y: 200, z: 600 });
  });

  test('pages: page by page the larger', () => {
    assert.deepEqual([...db.mergeRec(mine(), theirs(), 8).dwell], [30, 40, 20, 0, 0, 0, 0, 9]);
  });

  test('pages: a copy with another page count is spread over the pages here first', () => {
    const t = { ...theirs(), dwell: Uint16Array.of(50, 0, 0, 25), own: [{ k: 'own:b', title: 'Extra', from: 3, to: 4 }] };
    const m = db.mergeRec(mine(), t, 8);
    assert.deepEqual([...m.dwell], [50, 50, 10, 0, 0, 0, 25, 25]);
    assert.deepEqual(m.own[1], { k: 'own:b', title: 'Extra', from: 5, to: 8 });
  });

  test('pages: a record here that was never fitted takes the pages of the book', () => {
    const m = db.mergeRec(rec('here'), theirs(), 8);
    assert.equal(m.id, 'here');
    assert.deepEqual([...m.dwell], [5, 40, 20, 0, 0, 0, 0, 9]);
    assert.equal(m.secs, 700);
    assert.equal(m.deep, 3);
  });

  test('parts added by hand: by key, the one here as it is here', () => {
    assert.deepEqual(db.mergeRec(mine(), theirs(), 8).own, [{ k: 'own:a', title: 'Mine', from: 1, to: 4 }, { k: 'own:b', title: 'Extra', from: 5, to: 8 }]);
  });

  test('the depth here, unless there is none', () => {
    assert.equal(db.mergeRec(mine(), theirs(), 8).deep, 1);
    assert.equal(db.mergeRec({ ...mine(), deep: null }, theirs(), 8).deep, 3);
    assert.equal(db.mergeRec({ ...mine(), deep: 0 }, theirs(), 8).deep, 0);
  });

  test('joined to itself, a record stays as it is', () => {
    const a = mine();
    assert.deepEqual(db.mergeRec(a, a, 8), a);
    const once = db.mergeRec(mine(), theirs(), 8);
    assert.deepEqual(db.mergeRec(once, theirs(), 8), once);
  });

  test('neither of the two is changed', () => {
    const a = frozen(mine());
    const b = frozen(theirs());
    const [da, dbl] = [[...a.dwell], [...b.dwell]];
    db.mergeRec(a, b, 16);
    assert.deepEqual([[...a.dwell], [...b.dwell]], [da, dbl]);
    assert.equal(a.dwell.length, 8);
  });

  test('a book whose pages are not known: the longer of the two counts', () => {
    assert.equal(db.mergeRec(rec('here'), theirs(), undefined).dwell.length, 8);
    assert.equal(db.mergeRec(mine(), rec('there'), 0).dwell.length, 8);
  });
});

describe('a backup joined to what is here', () => {
  const here = () => ({
    recs: new Map([['h1', rec('h1', { done: { x: 100 }, secs: 10, days: { 100: 10 }, dwell: new Uint16Array(4) })]]),
    cards: new Map([['c1', card('c1', 'h1', { front: { t: 'mine' } })]]),
  });
  const back = () => ({
    recs: [rec('b1', { done: { x: 90, y: 95 }, secs: 30, days: { 100: 30 }, dwell: Uint16Array.of(0, 25, 0, 0) }), rec('b2', { done: { z: 1 } }), rec('b9', { done: { q: 1 } })],
    cards: [card('c1', 'b1', { front: { t: 'theirs' } }), card('c2', 'b1', { front: { t: '', pic: true }, back: { t: 'answer', pic: true } }), card('c3', 'b2', { front: { t: '', pic: true }, back: { t: '' } }), card('c4', 'b9'), card('c5', 'b2')],
    pics: [{ id: 'c2:f', card: 'c2', file: 'cards/c2-f.png', type: 'image/png', w: 4, h: 3 }, { id: 'c2:b', card: 'c2', file: 'cards/c2-b.png', type: 'image/png', w: 4, h: 3 }, { id: 'c3:f', card: 'c3', file: 'cards/c3-f.png', type: 'image/png', w: 1, h: 1 }],
  });
  const same = () => new Map([['b1', { id: 'h1', pages: 4 }], ['b2', { id: 'n2', pages: 10 }]]);

  test('a book that is here under another id: its record is joined, its cards are called by the id here', () => {
    const got = db.mergeStudy(here(), back(), same());
    assert.deepEqual(got.recs.map((r) => r.id), ['h1', 'n2']);
    assert.deepEqual(got.recs[0].done, { x: 90, y: 95 });
    assert.equal(got.recs[0].secs, 30);
    assert.deepEqual([...got.recs[0].dwell], [0, 25, 0, 0]);
    assert.equal(got.recs[1].dwell.length, 10);
    assert.deepEqual(got.cards.map((c) => [c.id, c.book]), [['c2', 'h1'], ['c3', 'n2'], ['c5', 'n2']]);
  });

  test('a book that is not here is passed over, with its cards', () => {
    const got = db.mergeStudy(here(), back(), same());
    assert.equal(got.recs.some((r) => r.id === 'b9'), false);
    assert.equal(got.cards.some((c) => c.id === 'c4'), false);
  });

  test('a card that is here stays as it is here', () => {
    const h = here();
    const got = db.mergeStudy(h, back(), same());
    assert.equal(got.cards.some((c) => c.id === 'c1'), false);
    assert.equal(h.cards.get('c1').front.t, 'mine');
  });

  test('the pictures of the new cards are asked for', () => {
    assert.deepEqual(db.mergeStudy(here(), back(), same()).pics.map((p) => p.file), ['cards/c2-f.png', 'cards/c2-b.png', 'cards/c3-f.png']);
  });

  test('a picture that is missing is left out, and a card with nothing left on it, too', () => {
    const got = db.mergeStudy(here(), back(), same(), (file) => file === 'cards/c2-b.png');
    assert.deepEqual(got.cards.map((c) => c.id), ['c2', 'c5']);
    assert.deepEqual([got.cards[0].front.pic, got.cards[0].back.pic], [false, true]);
    assert.deepEqual(got.pics.map((p) => p.id), ['c2:b']);
  });

  test('a card that says it has a picture the backup does not list has none', () => {
    const b = back();
    b.pics = [];
    const got = db.mergeStudy(here(), b, same());
    assert.deepEqual(got.cards.map((c) => c.id), ['c2', 'c5']);
    assert.equal(got.cards[0].back.pic, false);
    assert.deepEqual(got.pics, []);
  });

  test('two books of the backup that are one book here are joined one after the other', () => {
    const got = db.mergeStudy(here(), back(), new Map([['b1', { id: 'h1', pages: 4 }], ['b2', { id: 'h1', pages: 4 }]]));
    assert.equal(got.recs.length, 1);
    assert.deepEqual(got.recs[0].done, { x: 90, y: 95, z: 1 });
  });

  test('a card twice in a backup is taken once', () => {
    const b = back();
    b.cards.push(card('c5', 'b1'));
    assert.deepEqual(db.mergeStudy(here(), b, same()).cards.map((c) => c.id), ['c2', 'c3', 'c5']);
  });

  test('what is here, and what came, are not changed', () => {
    const h = here();
    const b = back();
    frozen([...h.recs.values()]);
    frozen([...h.cards.values()]);
    frozen(b);
    const got = db.mergeStudy(h, b, same());
    assert.notEqual(got.recs[0], h.recs.get('h1'));
    assert.deepEqual(h.recs.get('h1').done, { x: 100 });
    assert.equal(b.cards[1].book, 'b1');
  });

  test('brought back twice, the second time adds nothing', () => {
    const h = here();
    const first = db.mergeStudy(h, back(), same());
    for (const r of first.recs) h.recs.set(r.id, r);
    for (const c of first.cards) h.cards.set(c.id, c);
    const second = db.mergeStudy(h, back(), same());
    assert.deepEqual(second.cards, []);
    assert.deepEqual(second.recs, first.recs);
  });
});
