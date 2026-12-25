// What is kept about a book made from a text goes along with its words, however often the book is set anew; and what a
// backup knows better than the copy here.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { newSched, review } from '../../js/study/schedule.js';
import * as db from '../../js/study/db.js';

const DAY = 86400000;
const TODAY = Date.parse('2026-12-24T00:00:00Z') / DAY;
const rec = (id, more = {}) => ({ ...db.newRec(id), ...more });
const card = (id, book, more = {}) => db.cleanCard({ id, book, page: 3, made: (TODAY - 5) * DAY, day: TODAY - 5, front: { t: 'front' }, back: { t: 'back' }, ...more });

/** A text of numbered words, `was` of them on a page before and `now` afterwards: what textbook.js (followed) does. */
const follow = (was, now) => (page, v = 0.5, at = null) => {
  const word = at ? at[1] : (page - 1) * was + Math.min(was - 1, Math.floor(v * was));
  return { page: Math.floor(word / now) + 1, at: [0, word] };
};
const pageOf = (word, now) => Math.floor(word / now) + 1;

describe('a book set anew', () => {
  test('a card with a picture leads to the page its words are on now, whatever was tried in between', () => {
    const c = card('c1', 'b1', { page: 7, box: [0.1, 0.4, 0.9, 0.6] }); // (30 words a page: the middle of page 7 is word 195)
    let was = 30;
    for (const now of [11, 47, 8, 90, 13, 30]) {
      db.cardMoved(c, follow(was, now));
      assert.equal(c.page, pageOf(195, now), `${now} words a page`);
      was = now;
    }
    assert.equal(c.page, 7);
    assert.equal(c.box, null);
  });

  test('a card made of words knows how far down the page they stood', () => {
    const c = card('c1', 'b1', { page: 2, v: 0.95 });
    const plain = card('c2', 'b1', { page: 2 });
    db.cardMoved(c, follow(100, 20));
    db.cardMoved(plain, follow(100, 20));
    assert.equal(c.page, pageOf(195, 20));
    assert.equal(plain.page, pageOf(150, 20)); // (nothing known: the middle of it)
    assert.equal('v' in c, false);
  });

  test('a card that belongs to no page stays without one', () => {
    const c = card('c1', 'b1', { page: null });
    db.cardMoved(c, follow(30, 10));
    assert.equal(c.page, null);
    assert.equal('at' in c, false);
  });

  test('a part of your own covers the same words, there and back again', () => {
    let o = { k: 'own:a', title: 'Reading', from: 3, to: 5 }; // (words 60 to 149, 30 a page)
    let was = 30;
    for (const now of [7, 100, 12, 30]) {
      o = db.ownMoved(o, follow(was, now));
      assert.deepEqual([o.from, o.to], [pageOf(60, now), pageOf(149, now)], `${now} words a page`);
      was = now;
    }
    assert.deepEqual([o.k, o.title], ['own:a', 'Reading']);
  });

  test('in a book read from right to left the ends may change places', () => {
    const back = (page, v, at) => {
      const to = follow(30, 10)(page, v, at);
      return { ...to, page: 100 - to.page };
    };
    const o = db.ownMoved({ k: 'own:a', title: 'x', from: 3, to: 5 }, back);
    assert.ok(o.from < o.to);
  });

  test('the places are kept, and nothing that is none', () => {
    assert.deepEqual(card('c', 'b', { at: [3, 14] }).at, [3, 14]);
    assert.equal('at' in card('c', 'b', { at: [3, null] }), false);
    assert.equal('at' in card('c', 'b', { at: 'x' }), false);
    assert.equal(card('c', 'b', { v: 0.25 }).v, 0.25);
    assert.equal(card('c', 'b', { v: 7 }).v, 1);
    assert.equal('v' in card('c', 'b', { v: null }), false);
    const own = (at) => db.cleanRec({ id: 'b', own: [{ k: 'own:a', title: 't', from: 1, to: 2, at }] }).own[0];
    assert.deepEqual(own([[0, 1], [2, 3]]).at, [[0, 1], [2, 3]]);
    assert.equal('at' in own([[0, 1]]), false);
    assert.equal('at' in own(undefined), false);
  });
});

describe('what cannot be right', () => {
  test('a day no calendar has is dropped, and the others stay', () => {
    const r = db.cleanRec({ id: 'b', done: { a: TODAY, b: 1e300 }, due: { a: -1e9, b: TODAY + 3 } });
    assert.deepEqual(r.done, { a: TODAY });
    assert.deepEqual(r.due, { b: TODAY + 3 });
  });
});

describe('a backup that knows better', () => {
  test('a recall told back later there counts, and one that is through', () => {
    const step = (n, due, done = false) => ({ t0: TODAY - 20, step: n, due, done });
    const here = rec('h', { recall: { a: step(0, TODAY - 18), b: step(2, TODAY + 1), c: step(1, TODAY - 13) } });
    const there = rec('t', { recall: { a: step(1, TODAY - 13), b: step(1, TODAY - 13), c: step(3, null, true) } });
    const m = db.mergeRec(here, there, 8);
    assert.deepEqual([m.recall.a.step, m.recall.b.step, m.recall.c.done], [1, 2, true]);
  });

  test('the total is never less than either had (the oldest days are not kept one by one)', () => {
    const m = db.mergeRec(rec('h', { secs: 9000, days: { 100: 300 } }), rec('t', { secs: 400, days: { 101: 400 } }), 8);
    assert.equal(m.secs, 9000);
  });

  const now = (list) => ({ recs: new Map(), cards: new Map(list.map((c) => [c.id, c])) });
  const same = new Map([['b1', { id: 'h1', pages: 40 }]]);

  test('a card rated later there keeps its words here and takes that schedule', () => {
    const early = review(newSched(), 3, TODAY - 9);
    const late = review(early, 3, TODAY - 2);
    const mine = card('c1', 'h1', { front: { t: 'mine' }, sched: early, log: [[TODAY - 9, 3]] });
    const got = db.mergeStudy(now([mine]), { recs: [], cards: [card('c1', 'b1', { front: { t: 'theirs' }, sched: late, log: [[TODAY - 9, 3], [TODAY - 2, 3]] })], pics: [] }, same);
    assert.equal(got.cards.length, 1);
    assert.equal(got.cards[0].front.t, 'mine');
    assert.equal(got.cards[0].book, 'h1');
    assert.deepEqual(got.cards[0].sched, late);
    assert.equal(got.cards[0].log.length, 2);
    assert.deepEqual(mine.sched, early); // (what is here is not changed by the asking)
  });

  test('a card rated later here stays as it is', () => {
    const early = review(newSched(), 3, TODAY - 9);
    const late = review(early, 3, TODAY - 2);
    const got = db.mergeStudy(now([card('c1', 'h1', { sched: late })]), { recs: [], cards: [card('c1', 'b1', { sched: early })], pics: [] }, same);
    assert.equal(got.cards.length, 0);
  });

  test('a book that is set in another way there: its cards and parts are taken to where their words are here', () => {
    const to = new Map([['b1', { id: 'h1', pages: 40, follow: follow(30, 10) }]]);
    const back = { recs: [rec('b1', { own: [{ k: 'own:a', title: 'x', from: 3, to: 5 }], dwell: Uint16Array.of(9, 9) })], cards: [card('c9', 'b1', { page: 7, box: [0, 0.4, 1, 0.6] })], pics: [] };
    const got = db.mergeStudy(now([]), back, to);
    assert.deepEqual([got.recs[0].own[0].from, got.recs[0].own[0].to], [pageOf(60, 10), pageOf(149, 10)]);
    assert.equal(got.recs[0].dwell.length, 40);
    assert.equal(got.cards[0].page, pageOf(195, 10));
    assert.equal(back.cards[0].page, 7);
  });
});
