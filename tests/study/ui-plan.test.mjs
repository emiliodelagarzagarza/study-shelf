// What js/ui-plan.js works out without a page to stand in: days as a date field holds them, a day typed in words, and
// the page a typed name means. (The module also brings in js/text.js and with it pdf.js, which says on stderr that it
// has no canvas here; nothing in these tests draws.)
//
//   node --test tests/study/*.test.mjs
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { dayOfIso, firstOf, isoOf, pagesOf, shownDay, typedDay } from '../../js/ui-plan.js';
import { namesKnown, pageTyped, typedRange } from '../../js/study/plan.js';
import { dayOf } from '../../js/study/schedule.js';
import { Numbers } from '../../js/text.js';

const TODAY = 20811; // Thursday 24 December 2026

describe('days as a date field holds them', () => {
  test('isoOf writes the day as YYYY-MM-DD', () => {
    assert.equal(isoOf(TODAY), '2026-12-24');
    assert.equal(isoOf(0), '1970-01-01');
    assert.equal(isoOf(20826), '2027-01-08');
  });
  test('dayOfIso reads it back', () => {
    assert.equal(dayOfIso('2026-12-24'), TODAY);
    assert.equal(dayOfIso(' 2027-01-08 '), 20826);
    for (let d = TODAY - 400; d <= TODAY + 800; d++) assert.equal(dayOfIso(isoOf(d)), d);
  });
  test('dayOfIso: what is no date is null', () => {
    for (const s of ['', '2027-02-30', '2027-13-01', '2027-1-8', '08.01.2027', 'tomorrow', '2027-00-10']) assert.equal(dayOfIso(s), null, s);
  });
  test('the day is the one schedule.js counts for noon of that date', () => {
    assert.equal(dayOfIso('2027-01-08'), dayOf(new Date(2027, 0, 8, 12).getTime()));
    assert.equal(dayOfIso('2026-03-29'), dayOf(new Date(2026, 2, 29, 12).getTime()));
  });
});

describe('a day typed into the plain field', () => {
  const us = (s) => typedDay(s, TODAY, true);
  const eu = (s) => typedDay(s, TODAY, false);
  test('nothing typed is null', () => {
    assert.equal(us(''), null);
    assert.equal(us('   '), null);
  });
  test('a month by name, either way round, with or without the year', () => {
    for (const s of ['Jan 8', '8 Jan', 'jan 8', '8th Jan', 'January 8', 'Jan 8, 2027', '8 January 2027', '2027 Jan 8', 'Jan 8 27']) assert.equal(us(s), 20826, s);
    assert.equal(eu('8 Jan'), 20826);
    assert.equal(us('Sept 3'), dayOfIso('2027-09-03'));
  });
  test('without a year it is the next such day from today on', () => {
    assert.equal(us('Dec 24'), TODAY);
    assert.equal(us('Dec 28'), 20815);
    assert.equal(us('Dec 23'), dayOfIso('2027-12-23'));
    assert.equal(us('Feb 29'), undefined); // neither this year nor the next has one
  });
  test('numbers: the month first where dates are written so, else the day first', () => {
    assert.equal(us('1/8'), 20826);
    assert.equal(eu('1/8'), dayOfIso('2027-08-01'));
    assert.equal(us('12/28'), 20815);
    assert.equal(us('1/8/27'), 20826);
    assert.equal(us('1/8/2027'), 20826);
    assert.equal(eu('8.1.2027'), 20826);
    assert.equal(eu('8.1.'), 20826);
    assert.equal(us('2027-01-08'), 20826);
    assert.equal(eu('2027/1/8'), 20826);
  });
  test('what is no date is undefined', () => {
    for (const s of ['soon', 'Jan', '8', 'Feb 30', '31/12', 'ma 3', '1/2/3/4', 'Jan 8 2027 x', '13/40', '1/8/202']) assert.equal(us(s), undefined, s);
  });
  test('shownDay writes a day so that typedDay reads it back', () => {
    assert.equal(shownDay(20826), '8 Jan 2027');
    assert.equal(shownDay(TODAY), '24 Dec 2026');
    for (let d = TODAY - 30; d <= TODAY + 800; d++) {
      assert.equal(us(shownDay(d)), d);
      assert.equal(eu(shownDay(d)), d);
    }
  });
});

describe('the page a typed name means', () => {
  const plain = new Numbers({ pages: 120 });
  const roman = new Numbers({ pages: 9, nums: { labels: ['i', 'ii', 'iii', '1', '2', '3', '4', '5', '6'] } });
  const twice = new Numbers({ pages: 6, nums: { labels: ['1', '2', '3', '1', '2', '3'] } });
  const offset = new Numbers({ pages: 50, nums: { runs: [[1, null], [5, 4]] } }); // pages 1 to 4 bear no number; page 5 is "1"
  test('a book that counts from 1', () => {
    assert.equal(pageTyped(plain, '12', 1), 12);
    assert.equal(pageTyped(plain, ' 12 ', 1), 12);
    assert.equal(pageTyped(plain, '(3)', 1), 3);
    assert.equal(pageTyped(plain, '120', 1), 120);
    for (const s of ['500', '121', '0', '(0)', '(121)', 'abc', '12a', '1 2', '', '  ']) assert.equal(pageTyped(plain, s, 1), null, s);
  });
  test('names of the PDF: roman numbers, then 1, 2, 3', () => {
    assert.equal(pageTyped(roman, 'ii', 1), 2);
    assert.equal(pageTyped(roman, 'II', 1), 2);
    assert.equal(pageTyped(roman, '2', 1), 5);
    assert.equal(pageTyped(roman, '(2)', 1), 2);
    assert.equal(pageTyped(roman, '6', 1), 9);
    assert.equal(pageTyped(roman, 'iv', 1), null);
    assert.equal(pageTyped(roman, '7', 1), null); // Numbers.page would give the nearest, page 9: not here
  });
  test('printed numbers that begin after a few pages', () => {
    assert.equal(pageTyped(offset, '1', 1), 5);
    assert.equal(pageTyped(offset, '10', 1), 14);
    assert.equal(pageTyped(offset, '(2)', 1), 2);
    assert.equal(pageTyped(offset, '46', 1), 50);
    assert.equal(pageTyped(offset, '47', 1), null);
  });
  test('a name that comes twice: nearest to where you are; the end of a range looks onward first', () => {
    assert.equal(pageTyped(twice, '1', 5), 4);
    assert.equal(pageTyped(twice, '3', 4), 3);
    assert.equal(pageTyped(twice, '3', 4, true), 6);
    assert.equal(pageTyped(twice, '1', 6, true, true), 4); // read from right to left: onward is toward page 1
    assert.equal(pageTyped(twice, '9', 4, true), null);
  });
  test('pages typed before the printed numbers were known: found by them, or the nearest there is', () => {
    assert.deepEqual(typedRange(offset, ['10', '12'], 10), { from: 14, to: 16 });
    assert.deepEqual(typedRange(offset, ['10', ''], 10), { from: 14, to: 14 });
    assert.deepEqual(typedRange(offset, ['(3)', '2'], 3), { from: 3, to: 6 });
    assert.deepEqual(typedRange(offset, ['40', '49'], 40), { from: 44, to: 50 }); // (the last page is printed 46)
    assert.deepEqual(typedRange(twice, ['2', '1'], 2), { from: 2, to: 4 });
    assert.deepEqual(typedRange(twice, ['3', '2'], 6, true), { from: 5, to: 6 }); // (read from right to left)
    assert.deepEqual(typedRange(offset, ['iv', ''], 7), { from: 7, to: 7 }); // (no number at all: where it stood)
    assert.deepEqual([{}, { own: [] }, { nums: { v: 3 } }, { own: [[1, -50]] }].map(namesKnown), [false, false, true, true]);
  });
  test('pagesOf writes a range by the printed names, with an en dash', () => {
    assert.equal(pagesOf(plain, { from: 12, to: 18 }), '12–18');
    assert.equal(pagesOf(plain, { from: 12, to: 12 }), '12');
    assert.equal(pagesOf(roman, { from: 2, to: 5 }), 'ii–2');
    assert.equal(pagesOf(offset, { from: 3, to: 6 }), '(3)–2');
    assert.equal(pagesOf(plain, { from: 12, to: 11 }), '12'); // a part that counts no page of its own is still at its page
  });
  test('a book read from right to left begins at the other end', () => {
    const back = new Numbers({ pages: 6, rtl: true, nums: { labels: ['6', '5', '4', '3', '2', '1'] } }); // its last page lies first
    assert.equal(firstOf({ from: 30, to: 60 }), 30);
    assert.equal(firstOf({ from: 30, to: 60 }, true), 60);
    assert.equal(firstOf({ from: 60, to: 30 }, true), 60); // whichever way round the part is kept
    assert.equal(pagesOf(back, { from: 2, to: 5 }, true), '2–5');
    assert.equal(pagesOf(back, { from: 5, to: 2 }, true), '2–5');
    assert.equal(pagesOf(back, { from: 4, to: 4 }, true), '3');
  });
});
