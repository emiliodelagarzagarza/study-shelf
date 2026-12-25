// What js/study/plan.js promises, put to the test: the keys of a book's parts, the list made of an outline and of the
// parts added by hand (also of outlines that are out of order, share pages, have a root over everything or run from
// right to left), ticks, the sums over the list, and the dates.
//
//   node --test "tests/study/*.test.mjs"
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as plan from '../../js/study/plan.js';
import * as say from '../../js/study/say.js';

const E = (title, page, depth = 0) => ({ title, page, depth });
/** A row as the tests write it down: title, from, to, end, depth, up. */
const brief = (rows) => rows.map((r) => [r.title, r.from, r.to, r.end, r.depth, r.up]);
const titles = (rows, list) => list.map((i) => rows[i].title);

/** x, and everything in it, made unchangeable: whoever writes to it now throws. */
function frozen(x) {
  if (x && typeof x === 'object' && !ArrayBuffer.isView(x)) {
    Object.values(x).forEach(frozen);
    Object.freeze(x);
  }
  return x;
}

/** A calculus book of 120 pages: front matter up to page 8, three chapters, two with sections, and the answers. */
const CALC = {
  pages: 120,
  outline: [E('1 Limits', 9), E('1.1 Sequences', 9, 1), E('1.2 Series', 20, 1), E('1.3 Tests', 31, 1), E('2 Derivatives', 44), E('2.1 Rules', 46, 1), E('2.2 Chains', 60, 1), E('3 Integrals', 80), E('Answers', 110)],
};
const K = (title, nth = 0) => plan.keyOf(title, nth);
/** A record with seconds on some pages: dwell(120, [[9, 19, 30], [20, 25, 19]]) has 30 s on pages 9 … 19 and 19 s on 20 … 25. */
function dwell(pages, runs) {
  const d = new Uint16Array(pages);
  for (const [from, to, secs] of runs) for (let p = from; p <= to; p++) d[p - 1] = secs;
  return d;
}

// ------------------------------------------------------------------ keys
describe('keys', () => {
  test('the hash is FNV-1a, eight hex digits', () => {
    assert.equal(plan.hash(''), '811c9dc5');
    assert.equal(plan.hash('a'), 'e40c292c');
    assert.equal(plan.hash('foobar'), 'bf9cf968');
    assert.equal(plan.hash('exercises'), 'd94d3118');
    for (const t of ['', 'x', 'Chapter 1', '第一章', '\u{1F4D6} emoji', null, undefined, 12]) assert.match(plan.hash(t), /^[0-9a-f]{8}$/);
  });

  test('case, spacing and the form of the letters make no difference; the words do', () => {
    assert.equal(plan.hash('Exercises'), plan.hash('  exercises '));
    assert.equal(plan.hash('EXERCISES'), plan.hash('exercises'));
    assert.equal(plan.hash('A  B\u00a0C'), plan.hash('a b c'));
    assert.equal(plan.hash('\ufb01rst'), plan.hash('first')); // the ligature fi
    assert.equal(plan.hash('Ｃｈａｐｔｅｒ'), plan.hash('chapter')); // full-width letters
    assert.notEqual(plan.hash('1.1'), plan.hash('1.2'));
    assert.notEqual(plan.hash('Chapter 1'), plan.hash('Chapter 2'));
    assert.equal(plan.hash(null), plan.hash(''));
  });

  test('a key is the hash and how many of the same came before', () => {
    assert.equal(plan.keyOf('Exercises'), 'o:d94d3118.0');
    assert.equal(plan.keyOf('Exercises', 2), 'o:d94d3118.2');
    assert.deepEqual(plan.keysOf([E('1', 1), E('Exercises', 9, 1), E('2', 20), E('exercises ', null, 1), E('Exercises', 31, 1)]), ['o:340ca71c.0', 'o:d94d3118.0', 'o:370cabd5.0', 'o:d94d3118.1', 'o:d94d3118.2']);
    assert.deepEqual(plan.keysOf(undefined), []);
    assert.deepEqual(plan.keysOf([null, {}]), ['o:811c9dc5.0', 'o:811c9dc5.1']);
  });

  test('an entry without a page still counts: the keys after it do not move when its page is found', () => {
    const lost = [E('Exercises', null, 1), E('Exercises', 31, 1)];
    const found = [E('Exercises', 12, 1), E('Exercises', 31, 1)];
    assert.equal(plan.rowsOf({ pages: 50, outline: lost })[0].k, 'o:d94d3118.1');
    assert.equal(plan.rowsOf({ pages: 50, outline: found })[1].k, 'o:d94d3118.1');
  });

  test('a book set anew: other pages, other places in the list, the same keys', () => {
    const before = plan.rowsOf({ pages: 300, text: {}, outline: [E('Preface', 7), E('I', 11), E('II', 140)] });
    const after = plan.rowsOf({ pages: 412, text: {}, outline: [E('I', 9), E('II', 193), E('Preface', 405)] });
    const key = (rows, title) => rows.find((r) => r.title === title).k;
    for (const t of ['Preface', 'I', 'II']) assert.equal(key(before, t), key(after, t));
  });

});

// ------------------------------------------------------------------ rows
describe('rows', () => {
  test('a book without an outline, without pages, without anything: no rows, and no error', () => {
    for (const meta of [null, undefined, {}, { pages: 40 }, { pages: 40, outline: null }, { pages: 40, outline: [] }, { pages: 0, outline: [E('a', 1)] }, { outline: [E('a', 1)] }, { pages: 2.5, outline: [E('a', 1)] }, { pages: -3, outline: [E('a', 1)] }]) {
      assert.deepEqual(plan.rowsOf(meta, null), []);
    }
  });

  test('flat chapters: each ends before the next begins, the last with the book; the front matter is in no row', () => {
    const rows = plan.rowsOf({ pages: 300, outline: [E('Preface', 5), E('1 Sets', 11), E('2 Maps', 48), E('3 Groups', 97), E('Index', 290)] });
    assert.deepEqual(brief(rows), [
      ['Preface', 5, 10, 10, 0, -1],
      ['1 Sets', 11, 47, 47, 0, -1],
      ['2 Maps', 48, 96, 96, 0, -1],
      ['3 Groups', 97, 289, 289, 0, -1],
      ['Index', 290, 300, 300, 0, -1],
    ]);
    for (let p = 1; p <= 4; p++) assert.equal(plan.rowAt(rows, p), -1);
    assert.deepEqual(rows.map((r) => r.i), [0, 1, 2, 3, 4]);
    assert.ok(rows.every((r) => !r.own && r.kids.length === 0 && r.at === r.from));
  });

  test('chapters with sections: a section ends where the next begins and is handed on with that page', () => {
    const rows = plan.rowsOf(CALC);
    assert.deepEqual(brief(rows), [
      ['1 Limits', 9, 43, 43, 0, -1],
      ['1.1 Sequences', 9, 19, 20, 1, 0],
      ['1.2 Series', 20, 30, 31, 1, 0],
      ['1.3 Tests', 31, 43, 43, 1, 0], // the last of its chapter ends with the chapter
      ['2 Derivatives', 44, 79, 79, 0, -1],
      ['2.1 Rules', 46, 59, 60, 1, 4], // pages 44 and 45 are the chapter's alone
      ['2.2 Chains', 60, 79, 79, 1, 4],
      ['3 Integrals', 80, 109, 109, 0, -1],
      ['Answers', 110, 120, 120, 0, -1],
    ]);
    assert.deepEqual(rows[0].kids, [1, 2, 3]);
    assert.deepEqual(rows[4].kids, [5, 6]);
    assert.deepEqual(rows[1], { i: 1, k: 'o:26d8dc6f.0', title: '1.1 Sequences', depth: 1, from: 9, to: 19, end: 20, own: false, up: 0, kids: [], at: 9 });
  });

  test('several on one page: the last of them goes on from there, the others have that page alone', () => {
    const rows = plan.rowsOf({
      pages: 60,
      outline: [E('2 Vectors', 30), E('2.1 Definitions', 30, 1), E('2.2 Examples', 30, 1), E('2.3 Norms', 31, 1), E('2.4 Angles', 31, 1), E('2.5 Bases', 31, 1), E('3 Matrices', 40), E('3.1 A', 40, 1), E('3.2 B', 40, 1)],
    });
    assert.deepEqual(brief(rows), [
      ['2 Vectors', 30, 39, 39, 0, -1],
      ['2.1 Definitions', 30, 30, 30, 1, 0],
      ['2.2 Examples', 30, 30, 31, 1, 0],
      ['2.3 Norms', 31, 31, 31, 1, 0],
      ['2.4 Angles', 31, 31, 31, 1, 0],
      ['2.5 Bases', 31, 39, 39, 1, 0],
      ['3 Matrices', 40, 60, 60, 0, -1],
      ['3.1 A', 40, 40, 40, 1, 6],
      ['3.2 B', 40, 60, 60, 1, 6],
    ]);
    // the shared page counts for the later row
    assert.equal(rows[plan.rowAt(rows, 30)].title, '2.2 Examples');
    assert.equal(rows[plan.rowAt(rows, 31)].title, '2.5 Bases');
    assert.equal(rows[plan.rowAt(rows, 40)].title, '3.2 B');
  });

  test('chapters that begin anywhere on a page, as in lecture notes: each is handed on with the page its end stands on', () => {
    const rows = plan.rowsOf({
      pages: 8,
      outline: [E('1 Introduction', 1), E('1.1 Graphs', 1, 1), E('1.2 Trees', 2, 1), E('2 Traversal', 2), E('2.1 Breadth first', 3, 1), E('2.2 Depth first', 4, 1), E('3 Shortest paths', 5), E('3.1 Dijkstra', 5, 1), E('3.2 Proof', 7, 1), E('4 Trees', 7)],
    });
    assert.deepEqual(brief(rows), [
      ['1 Introduction', 1, 2, 2, 0, -1],
      ['1.1 Graphs', 1, 1, 2, 1, 0],
      ['1.2 Trees', 2, 2, 2, 1, 0],
      ['2 Traversal', 2, 4, 5, 0, -1], // (nothing says that 2.2 ends on page 5; but here chapters begin in mid page)
      ['2.1 Breadth first', 3, 3, 4, 1, 3],
      ['2.2 Depth first', 4, 4, 5, 1, 3],
      ['3 Shortest paths', 5, 7, 7, 0, -1],
      ['3.1 Dijkstra', 5, 6, 7, 1, 6],
      ['3.2 Proof', 7, 7, 7, 1, 6],
      ['4 Trees', 7, 8, 8, 0, -1],
    ]);
    // two chapters on one page tell the same; in a textbook, where each has a page of its own, no page is added
    assert.deepEqual(plan.rowsOf({ pages: 9, outline: [E('a', 1), E('b', 4), E('c', 4), E('d', 7)] }).map((r) => r.end), [4, 4, 7, 9]);
    assert.deepEqual(plan.rowsOf({ pages: 9, outline: [E('a', 1), E('b', 4), E('d', 7)] }).map((r) => r.end), [3, 6, 9]);
  });

  test('one entry over all the others is the book, not a level', () => {
    const rows = plan.rowsOf({ pages: 200, outline: [E('Calculus', 1), E('1 Limits', 15, 1), E('1.1 Sequences', 15, 2), E('1.2 Series', 40, 2), E('2 Derivatives', 90, 1), E('2.1 Rules', 92, 2)] });
    assert.deepEqual(brief(rows), [
      ['1 Limits', 15, 89, 89, 0, -1],
      ['1.1 Sequences', 15, 39, 40, 1, 0],
      ['1.2 Series', 40, 89, 89, 1, 0],
      ['2 Derivatives', 90, 200, 200, 0, -1],
      ['2.1 Rules', 92, 200, 200, 1, 3],
    ]);
    assert.equal(plan.rowAt(rows, 7), -1); // what the root had before its first chapter is front matter now
    // … and a root over a root
    assert.deepEqual(brief(plan.rowsOf({ pages: 90, outline: [E('Book', 1), E('Text', 3, 1), E('One', 5, 2), E('Two', 30, 2), E('Three', 61, 2)] })), [
      ['One', 5, 29, 29, 0, -1],
      ['Two', 30, 60, 60, 0, -1],
      ['Three', 61, 90, 90, 0, -1],
    ]);
    // … but an outline of one entry keeps it, and two roots are two chapters
    assert.deepEqual(brief(plan.rowsOf({ pages: 12, outline: [E('Notes', 2)] })), [['Notes', 2, 12, 12, 0, -1]]);
    assert.deepEqual(brief(plan.rowsOf({ pages: 50, outline: [E('Cover', 1), E('Book', 3), E('One', 5, 1), E('Two', 30, 1)] })), [
      ['Cover', 1, 2, 2, 0, -1],
      ['Book', 3, 50, 50, 0, -1],
      ['One', 5, 29, 30, 1, 1],
      ['Two', 30, 50, 50, 1, 1],
    ]);
  });

  test('entries without a page are no rows; what was under them goes up a level, and not under the entry before', () => {
    const rows = plan.rowsOf({
      pages: 150,
      outline: [E('Preface', 5), E('Part I', null), E('1 One', 10, 1), E('2 Two', 40, 1), E('Part II', 80), E('3 Three', 80, 1), E('Lost', null, 1), E('4 Four', 120, 1), E('Appendix', undefined)],
    });
    assert.deepEqual(brief(rows), [
      ['Preface', 5, 9, 9, 0, -1],
      ['1 One', 10, 39, 39, 0, -1],
      ['2 Two', 40, 79, 79, 0, -1],
      ['Part II', 80, 150, 150, 0, -1],
      ['3 Three', 80, 119, 120, 1, 3],
      ['4 Four', 120, 150, 150, 1, 3],
    ]);
    // three deep, the middle one without a page
    assert.deepEqual(brief(plan.rowsOf({ pages: 100, outline: [E('A', 3), E('ghost', null, 1), E('a.x.1', 5, 2), E('a.x.2', 9, 2), E('B', 50), E('b.1', 55, 1)] })), [
      ['A', 3, 49, 49, 0, -1],
      ['a.x.1', 5, 8, 9, 1, 0],
      ['a.x.2', 9, 49, 49, 1, 0],
      ['B', 50, 100, 100, 0, -1],
      ['b.1', 55, 100, 100, 1, 3],
    ]);
  });

  test('pages that are none: outside the book, halves, text. Depths that are none: clamped to 0 … 3, gaps closed', () => {
    assert.deepEqual(brief(plan.rowsOf({ pages: 30, outline: [E('zero', 0), E('one', 1), E('half', 7.5), E('far', 31), E('text', '12'), E('minus', -4), E('last', 30)] })), [
      ['one', 1, 29, 29, 0, -1],
      ['last', 30, 30, 30, 0, -1],
    ]);
    assert.deepEqual(brief(plan.rowsOf({ pages: 100, outline: [E('a', 5, 2), E('b', 10, 0), E('c', 20, 3), E('d', 30, 1), E('e', 40, 7), E('f', 50, -2), E('g', 60, 1.9), E('h', 70, NaN)] })), [
      ['a', 5, 9, 9, 0, -1],
      ['b', 10, 49, 49, 0, -1],
      ['c', 20, 29, 30, 1, 1],
      ['d', 30, 49, 49, 1, 1],
      ['e', 40, 49, 49, 2, 3],
      ['f', 50, 69, 69, 0, -1],
      ['g', 60, 69, 69, 1, 5],
      ['h', 70, 100, 100, 0, -1],
    ]);
    assert.deepEqual(brief(plan.rowsOf({ pages: 20, outline: [null, undefined, 3, 'x', {}, { title: null, page: 4 }, E('fine', 9)] })), [
      ['', 4, 8, 8, 0, -1],
      ['fine', 9, 20, 20, 0, -1],
    ]);
  });

  test('out of order: a part ends before the next page on which one of its level begins, wherever that stands in the list', () => {
    assert.deepEqual(brief(plan.rowsOf({ pages: 500, outline: [E('1', 10), E('2', 50), E('Solutions', 400), E('3', 90), E('4', 130)] })), [
      ['1', 10, 49, 49, 0, -1],
      ['2', 50, 89, 89, 0, -1],
      ['Solutions', 400, 500, 500, 0, -1],
      ['3', 90, 129, 129, 0, -1],
      ['4', 130, 399, 399, 0, -1],
    ]);
    assert.deepEqual(brief(plan.rowsOf({ pages: 200, outline: [E('1', 10), E('2', 50), E('Appendix', 5), E('3', 90)] })), [
      ['1', 10, 49, 49, 0, -1],
      ['2', 50, 89, 89, 0, -1],
      ['Appendix', 5, 9, 9, 0, -1],
      ['3', 90, 200, 200, 0, -1],
    ]);
  });

  test('a section that begins outside its chapter is held inside it; where it leads is kept', () => {
    const rows = plan.rowsOf({ pages: 500, outline: [E('1', 10), E('2', 50), E('2.1', 48, 1), E('2.2', 55, 1), E('Answers to 2', 480, 1), E('3', 90)] });
    assert.deepEqual(brief(rows), [
      ['1', 10, 49, 49, 0, -1],
      ['2', 50, 89, 89, 0, -1],
      ['2.1', 50, 54, 55, 1, 1],
      ['2.2', 55, 88, 89, 1, 1],
      ['Answers to 2', 89, 89, 89, 1, 1],
      ['3', 90, 500, 500, 0, -1],
    ]);
    assert.deepEqual(rows.map((r) => r.at), [10, 50, 48, 55, 480, 90]);
  });

  test('all on one page', () => {
    assert.deepEqual(brief(plan.rowsOf({ pages: 9, outline: [E('a', 4), E('b', 4), E('c', 4), E('d', 4, 1), E('e', 4, 1)] })), [
      ['a', 4, 4, 4, 0, -1],
      ['b', 4, 4, 4, 0, -1],
      ['c', 4, 9, 9, 0, -1],
      ['d', 4, 4, 4, 1, 2],
      ['e', 4, 9, 9, 1, 2],
    ]);
  });

  test('right to left: the PDF pages run backwards, the ranges are still from ≤ to, and end lies below', () => {
    const rows = plan.rowsOf({ pages: 18, rtl: true, outline: [E('第一章', 18), E('第二章', 13), E('第三章', 7)] });
    assert.deepEqual(brief(rows), [
      ['第一章', 14, 18, 14, 0, -1],
      ['第二章', 8, 13, 8, 0, -1],
      ['第三章', 1, 7, 1, 0, -1],
    ]);
    assert.deepEqual(rows.map((r) => r.at), [18, 13, 7]);
    assert.equal(rows[plan.rowAt(rows, 13)].title, '第二章');
    assert.equal(rows[plan.rowAt(rows, 14)].title, '第一章');
    const deep = plan.rowsOf({ pages: 60, rtl: true, outline: [E('序', 60), E('一', 55), E('一の一', 55, 1), E('一の二', 49, 1), E('二', 40), E('二の一', 38, 1), E('三', 12)] });
    assert.deepEqual(brief(deep), [
      ['序', 56, 60, 56, 0, -1],
      ['一', 41, 55, 41, 0, -1],
      ['一の一', 50, 55, 49, 1, 1], // handed on with page 49, on which the next begins
      ['一の二', 41, 49, 41, 1, 1],
      ['二', 13, 40, 13, 0, -1],
      ['二の一', 13, 38, 13, 1, 4], // pages 39 and 40 are the chapter's alone
      ['三', 1, 12, 1, 0, -1],
    ]);
    assert.deepEqual(plan.handPages(deep[2]), { from: 49, to: 55 });
    assert.deepEqual(plan.handPages(deep[1]), { from: 41, to: 55 });
    // out of order as well
    assert.deepEqual(brief(plan.rowsOf({ pages: 60, rtl: true, outline: [E('一', 55), E('三', 12), E('二', 40)] })), [
      ['一', 41, 55, 41, 0, -1],
      ['三', 1, 12, 1, 0, -1],
      ['二', 13, 40, 13, 0, -1],
    ]);
  });

  test('handPages: the pages to hand on, in the order of the PDF', () => {
    const rows = plan.rowsOf(CALC);
    assert.deepEqual(plan.handPages(rows[1]), { from: 9, to: 20 });
    assert.deepEqual(plan.handPages(rows[3]), { from: 31, to: 43 });
    assert.deepEqual(plan.handPages(rows[0]), { from: 9, to: 43 });
  });

  test('parts added by hand: whole, at the level of the chapters, where their first page puts them', () => {
    const own = [{ k: 'own:b', title: 'Lecture 2', from: 13, to: 30 }, { k: 'own:a', title: 'Lecture 1', from: 1, to: 12 }, { k: 'own:c', title: 'Lecture 3', from: 31, to: 48 }];
    const rows = plan.rowsOf({ pages: 48 }, { own });
    assert.deepEqual(brief(rows), [
      ['Lecture 1', 1, 12, 12, 0, -1],
      ['Lecture 2', 13, 30, 30, 0, -1],
      ['Lecture 3', 31, 48, 48, 0, -1],
    ]);
    assert.deepEqual(rows[0], { i: 0, k: 'own:a', title: 'Lecture 1', depth: 0, from: 1, to: 12, end: 12, own: true, up: -1, kids: [], at: 1 });
  });

  test('… turned round, out of the book, broken: put right, held inside, left out', () => {
    const rows = plan.rowsOf({ pages: 48 }, { own: [{ k: 'own:a', title: 'Week 1', from: 1, to: 30 }, { k: 'own:b', title: 'Proof', from: 12, to: 10 }, { k: 'own:c', title: 'Gone', from: 90, to: 99 }, { k: 'own:d', title: 'Bad', from: NaN, to: 3 }, { title: 'No key', from: 1, to: 2 }, null] });
    assert.deepEqual(brief(rows), [
      ['Week 1', 1, 30, 30, 0, -1],
      ['Proof', 10, 12, 12, 0, -1],
      ['Gone', 48, 48, 48, 0, -1],
    ]);
  });

  test('… among an outline: before the chapter that begins later, after one that begins on the same page', () => {
    const own = [{ k: 'own:x', title: 'Problem set 3', from: 100, to: 104 }, { k: 'own:y', title: 'Front', from: 1, to: 8 }, { k: 'own:z', title: 'Same start as 2', from: 44, to: 45 }, { k: 'own:w', title: 'Inside 1', from: 12, to: 14 }];
    const rows = plan.rowsOf(CALC, { own });
    assert.deepEqual(rows.map((r) => r.title), ['Front', '1 Limits', '1.1 Sequences', '1.2 Series', '1.3 Tests', 'Inside 1', '2 Derivatives', '2.1 Rules', '2.2 Chains', 'Same start as 2', '3 Integrals', 'Problem set 3', 'Answers']);
    assert.deepEqual(rows.filter((r) => r.own).map((r) => [r.from, r.to, r.end, r.depth, r.up]), [[1, 8, 8, 0, -1], [12, 14, 14, 0, -1], [44, 45, 45, 0, -1], [100, 104, 104, 0, -1]]);
    // the outline's own rows are as they are without them
    assert.deepEqual(rows.filter((r) => !r.own).map((r) => [r.title, r.from, r.to, r.end]), plan.rowsOf(CALC).map((r) => [r.title, r.from, r.to, r.end]));
    assert.deepEqual(rows[1].kids, [2, 3, 4]);
    assert.equal(rows[2].up, 1);
  });

  test('… in a book read from right to left', () => {
    const rows = plan.rowsOf({ pages: 18, rtl: true, outline: [E('第一章', 18), E('第二章', 13), E('第三章', 7)] }, { own: [{ k: 'own:r', title: 'あとがき', from: 1, to: 3 }, { k: 'own:s', title: 'まえがき', from: 17, to: 18 }] });
    assert.deepEqual(rows.map((r) => [r.title, r.from, r.to, r.end, r.at]), [
      ['第一章', 14, 18, 14, 18],
      ['まえがき', 17, 18, 17, 18],
      ['第二章', 8, 13, 8, 13],
      ['第三章', 1, 7, 1, 7],
      ['あとがき', 1, 3, 1, 3],
    ]);
  });

  test('an outline of 2,000 entries is taken in whole', () => {
    const rows = plan.rowsOf({ pages: 4100, outline: Array.from({ length: 2000 }, (x, i) => E(`n${i}`, 1 + i * 2, i % 10 ? 1 : 0)) });
    assert.equal(rows.length, 2000);
    assert.deepEqual([rows[1999].from, rows[1999].to], [3999, 4100]);
    assert.equal(rows.filter((r) => r.depth === 0).length, 200);
  });

  test('nothing handed in is changed, and two calls give the same', () => {
    const meta = frozen({ pages: 120, outline: CALC.outline.map((o) => ({ ...o })) });
    const rec = frozen({ own: [{ k: 'own:x', title: 'Problem set 3', from: 104, to: 100 }], done: {}, due: {} });
    assert.deepEqual(plan.rowsOf(meta, rec), plan.rowsOf(meta, rec));
  });

  test('find, under, above', () => {
    const rows = plan.rowsOf({
      pages: 400,
      outline: [E('I Foundations', 21), E('1 Role', 25, 1), E('1.1 Algorithms', 25, 2), E('1.1.1 Sorting', 26, 3), E('1.1.2 Searching', 28, 3), E('1.2 Technology', 31, 2), E('2 Start', 36, 1), E('II Sorting', 167), E('6 Heapsort', 171, 1)],
    });
    assert.equal(plan.find(rows, K('1.2 Technology')), 5);
    assert.equal(plan.find(rows, 'o:00000000.0'), -1);
    assert.deepEqual(plan.under(rows, 0), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(plan.under(rows, 1), [2, 3, 4, 5]);
    assert.deepEqual(plan.under(rows, 4), []);
    assert.deepEqual(plan.above(rows, 4), [2, 1, 0]);
    assert.deepEqual(plan.above(rows, 7), []);
    assert.deepEqual(brief(rows).slice(0, 7), [
      ['I Foundations', 21, 166, 166, 0, -1],
      ['1 Role', 25, 35, 36, 1, 0],
      ['1.1 Algorithms', 25, 30, 31, 2, 1],
      ['1.1.1 Sorting', 26, 27, 28, 3, 2],
      ['1.1.2 Searching', 28, 30, 31, 3, 2], // the last under 1.1: handed on as 1.1 is
      ['1.2 Technology', 31, 35, 36, 2, 1],
      ['2 Start', 36, 166, 166, 1, 0],
    ]);
  });
});

// ------------------------------------------------------------------ how deep the list goes
describe('depth', () => {
  const flat = plan.rowsOf({ pages: 300, outline: [E('1', 11), E('2', 48)] });
  const two = plan.rowsOf(CALC);
  const four = plan.rowsOf({ pages: 400, outline: [E('I', 21), E('1', 25, 1), E('1.1', 25, 2), E('1.1.1', 26, 3), E('II', 167)] });

  test('of itself: chapters with their sections, unless that is more than 160 rows', () => {
    assert.equal(plan.autoDeep([]), 0);
    assert.equal(plan.autoDeep(flat), 0);
    assert.equal(plan.autoDeep(two), 1);
    assert.equal(plan.autoDeep(four), 1);
    const book = (chapters, sections) => {
      const outline = [];
      for (let c = 0; c < chapters; c++) {
        outline.push(E(`c${c}`, 1 + c * 20));
        for (let s = 0; s < sections; s++) outline.push(E(`c${c}s${s}`, 1 + c * 20 + s, 1));
      }
      return plan.rowsOf({ pages: chapters * 20, outline });
    };
    assert.equal(plan.autoDeep(book(20, 7)), 1); // 160 rows
    assert.equal(plan.autoDeep(book(23, 6)), 0); // 161 rows
    assert.equal(plan.AUTO_MOST, 160);
  });

  test('for a record: as was chosen, else of itself, never deeper than there are levels; 2 and 3 are both everything', () => {
    assert.equal(plan.deepOf(null, two), 1);
    assert.equal(plan.deepOf({ deep: null }, two), 1);
    assert.equal(plan.deepOf({ deep: 0 }, two), 0);
    assert.equal(plan.deepOf({ deep: 3 }, two), 1);
    assert.equal(plan.deepOf({ deep: 3 }, four), 3);
    assert.equal(plan.deepOf({ deep: 2 }, four), 3);
    assert.equal(plan.deepOf({ deep: 1 }, four), 1);
    assert.equal(plan.deepOf({ deep: 1 }, flat), 0);
    assert.equal(plan.deepOf({ deep: 'x' }, two), 1);
    assert.equal(plan.depthOf(flat), 0);
    assert.equal(plan.depthOf(four), 3);
    assert.equal(plan.depthOf([]), 0);
  });

  test('what there is to choose from, and which of it is in force', () => {
    assert.deepEqual(plan.levels(flat), [0]);
    assert.deepEqual(plan.levels(two), [0, 1]);
    assert.deepEqual(plan.levels(four), [0, 1, 3]);
    assert.equal(plan.levelOf({ deep: 2 }, four), 3);
    assert.equal(plan.levelOf({ deep: null }, four), 1);
    assert.equal(plan.levelOf({ deep: 3 }, two), 1);
    assert.equal(plan.levelOf(null, flat), 0);
  });

  test('the rows shown, and those among them that are counted', () => {
    assert.deepEqual(titles(two, plan.shown(two, 0)), ['1 Limits', '2 Derivatives', '3 Integrals', 'Answers']);
    assert.deepEqual(plan.shown(two, 1), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(titles(two, plan.leavesAt(two, 0)), ['1 Limits', '2 Derivatives', '3 Integrals', 'Answers']);
    assert.deepEqual(titles(two, plan.leavesAt(two, 1)), ['1.1 Sequences', '1.2 Series', '1.3 Tests', '2.1 Rules', '2.2 Chains', '3 Integrals', 'Answers']);
    assert.deepEqual(titles(four, plan.leavesAt(four, 2)), ['1.1', 'II']);
    assert.deepEqual(titles(four, plan.leavesAt(four, 3)), ['1.1.1', 'II']);
    // a hand-made part is a chapter with nothing under it: shown and counted at every depth
    const mixed = plan.rowsOf(CALC, { own: [{ k: 'own:x', title: 'Problem set 3', from: 100, to: 104 }] });
    assert.ok(titles(mixed, plan.leavesAt(mixed, 0)).includes('Problem set 3'));
    assert.ok(titles(mixed, plan.leavesAt(mixed, 1)).includes('Problem set 3'));
  });
});

// ------------------------------------------------------------------ ticks
describe('ticks', () => {
  const rows = plan.rowsOf(CALC);
  const names = (flags) => rows.filter((r) => flags[r.i]).map((r) => r.title);
  const at = (title) => rows.findIndex((r) => r.title === title);

  test('nothing ticked: nothing read, also without a record', () => {
    assert.deepEqual(names(plan.doneAll(null, rows)), []);
    assert.deepEqual(names(plan.doneAll({}, rows)), []);
    assert.equal(plan.isDone({ done: {} }, rows, 0), false);
    assert.equal(plan.isDone(null, rows, 99), false); // (no such row: not read)
  });

  test('ticking a row ticks all that is under it; the ticks come back as a new map of days, the record is left alone', () => {
    const rec = frozen({ done: {} });
    const done = plan.tick(rec, rows, at('1 Limits'), 500);
    assert.deepEqual(done, { [K('1 Limits')]: 500, [K('1.1 Sequences')]: 500, [K('1.2 Series')]: 500, [K('1.3 Tests')]: 500 });
    assert.notEqual(done, rec.done);
    assert.deepEqual(names(plan.doneAll({ done }, rows)), ['1 Limits', '1.1 Sequences', '1.2 Series', '1.3 Tests']);
    assert.equal(plan.isDone({ done }, rows, at('1.2 Series')), true);
  });

  test('what was ticked before keeps its day', () => {
    const done = plan.tick({ done: { [K('1.2 Series')]: 480 } }, rows, at('1 Limits'), 500);
    assert.deepEqual(done, { [K('1.2 Series')]: 480, [K('1 Limits')]: 500, [K('1.1 Sequences')]: 500, [K('1.3 Tests')]: 500 });
  });

  test('a row with all under it ticked shows as ticked, though it has no tick of its own', () => {
    let done = {};
    for (const s of ['2.1 Rules', '2.2 Chains']) done = plan.tick({ done }, rows, at(s), 500);
    assert.equal(done[K('2 Derivatives')], undefined);
    assert.deepEqual(names(plan.doneAll({ done }, rows)), ['2 Derivatives', '2.1 Rules', '2.2 Chains']);
    assert.equal(plan.isDone({ done }, rows, 4), true);
    done = plan.tick({ done }, rows, at('1.1 Sequences'), 500);
    assert.equal(plan.isDone({ done }, rows, 0), false); // one of three
  });

  test('unticking a row unticks all that is under it and every ticked row above it', () => {
    const all = plan.tick({ done: {} }, rows, at('1 Limits'), 500);
    const done = plan.untick(frozen({ done: all }), rows, at('1.2 Series'));
    assert.deepEqual(done, { [K('1.1 Sequences')]: 500, [K('1.3 Tests')]: 500 });
    assert.deepEqual(names(plan.doneAll({ done }, rows)), ['1.1 Sequences', '1.3 Tests']);
    assert.deepEqual(plan.untick({ done: all }, rows, at('1 Limits')), {});
  });

  test('a chapter that shows as ticked for its sections alone can be unticked', () => {
    let done = {};
    for (const s of ['2.1 Rules', '2.2 Chains']) done = plan.tick({ done }, rows, at(s), 500);
    assert.deepEqual(plan.untick({ done }, rows, at('2 Derivatives')), {});
  });

  test('a row that came into the outline after its chapter was ticked is read with it; unticking it leaves its neighbours read', () => {
    // the chapter and two of its sections were ticked; a third section has no tick of its own
    const done = { [K('1 Limits')]: 400, [K('1.1 Sequences')]: 400, [K('1.2 Series')]: 400 };
    assert.deepEqual(names(plan.doneAll({ done }, rows)), ['1 Limits', '1.1 Sequences', '1.2 Series', '1.3 Tests']);
    const then = plan.untick({ done }, rows, at('1.1 Sequences'));
    assert.deepEqual(then, { [K('1.2 Series')]: 400, [K('1.3 Tests')]: 400 }); // 1.3 got the chapter's tick for itself
    assert.deepEqual(names(plan.doneAll({ done: then }, rows)), ['1.2 Series', '1.3 Tests']);
  });

  test('a row that is not there, a day that is none: nothing changes; ticks whose rows are gone stay where they are', () => {
    const done = { 'o:deadbeef.0': 300 };
    for (const i of [-1, 99, undefined]) {
      assert.deepEqual(plan.tick({ done }, rows, i, 500), done);
      assert.deepEqual(plan.untick({ done }, rows, i), done);
    }
    assert.deepEqual(plan.tick({ done }, rows, 0, NaN), done);
    assert.deepEqual(plan.tick({ done }, rows, 0, undefined), done);
    assert.deepEqual(plan.tick({ done }, rows, at('Answers'), 500), { 'o:deadbeef.0': 300, [K('Answers')]: 500 });
    assert.deepEqual(plan.tick(null, rows, at('Answers'), 500), { [K('Answers')]: 500 });
    assert.deepEqual(names(plan.doneAll({ done }, rows)), []);
  });

  test('every day in what comes back is a number: study.js takes it for the new ticks by that', () => {
    let done = {};
    for (const i of [0, 4, 7, 8]) done = plan.tick({ done }, rows, i, 20811);
    done = plan.untick({ done }, rows, 5);
    assert.ok(Object.values(done).every(Number.isFinite));
    assert.equal(Object.keys(done).length, 7);
  });

  test('hand-made parts are ticked by themselves', () => {
    const mixed = plan.rowsOf(CALC, { own: [{ k: 'own:x', title: 'Problem set 3', from: 100, to: 104 }] });
    const i = plan.find(mixed, 'own:x');
    const done = plan.tick({ done: {} }, mixed, i, 500);
    assert.deepEqual(done, { 'own:x': 500 });
    assert.deepEqual(mixed.filter((r) => plan.doneAll({ done }, mixed)[r.i]).map((r) => r.title), ['Problem set 3']);
    assert.deepEqual(plan.untick({ done }, mixed, i), {});
  });
});

// ------------------------------------------------------------------ pages
describe('pages', () => {
  const rows = plan.rowsOf(CALC);
  const own = [{ k: 'own:x', title: 'Problem set 3', from: 100, to: 104 }, { k: 'own:w', title: 'Inside 1', from: 12, to: 14 }, { k: 'own:v', title: 'Wide', from: 10, to: 30 }, { k: 'own:f', title: 'Front', from: 1, to: 8 }];
  const mixed = plan.rowsOf(CALC, { own });

  test('rowAt: the deepest row that has the page', () => {
    assert.equal(plan.rowAt(rows, 1), -1);
    assert.equal(plan.rowAt(rows, 8), -1);
    assert.equal(rows[plan.rowAt(rows, 9)].title, '1.1 Sequences');
    assert.equal(rows[plan.rowAt(rows, 19)].title, '1.1 Sequences');
    assert.equal(rows[plan.rowAt(rows, 20)].title, '1.2 Series');
    assert.equal(rows[plan.rowAt(rows, 44)].title, '2 Derivatives'); // before its first section
    assert.equal(rows[plan.rowAt(rows, 46)].title, '2.1 Rules');
    assert.equal(rows[plan.rowAt(rows, 120)].title, 'Answers');
    assert.equal(plan.rowAt(rows, 121), -1);
    assert.equal(plan.rowAt(rows, 0), -1);
    assert.equal(plan.rowAt([], 5), -1);
  });

  test('… of the outline where it has one; else the smallest hand-made part', () => {
    assert.equal(mixed[plan.rowAt(mixed, 13)].title, '1.1 Sequences');
    assert.equal(mixed[plan.rowAt(mixed, 102)].title, '3 Integrals');
    assert.equal(mixed[plan.rowAt(mixed, 5)].title, 'Front');
    const only = plan.rowsOf({ pages: 48 }, { own: [{ k: 'own:a', title: 'Week 1', from: 1, to: 30 }, { k: 'own:b', title: 'Proof', from: 10, to: 12 }] });
    assert.equal(only[plan.rowAt(only, 11)].title, 'Proof');
    assert.equal(only[plan.rowAt(only, 20)].title, 'Week 1');
    assert.equal(plan.rowAt(only, 40), -1);
  });

  test('rowsAt: where the time on a page goes: that row of the outline, and every hand-made part with the page', () => {
    assert.deepEqual(titles(mixed, plan.rowsAt(mixed, 13)), ['1.1 Sequences', 'Wide', 'Inside 1']); // (in the list's order: Wide begins on page 10)
    assert.deepEqual(titles(mixed, plan.rowsAt(mixed, 25)), ['1.2 Series', 'Wide']);
    assert.deepEqual(titles(mixed, plan.rowsAt(mixed, 5)), ['Front']);
    assert.deepEqual(titles(mixed, plan.rowsAt(mixed, 60)), ['2.2 Chains']);
    assert.deepEqual(plan.rowsAt(rows, 3), []);
  });

  test('hereAt: the rows to mark in a list of that depth', () => {
    assert.deepEqual(titles(rows, plan.hereAt(rows, 1, 25)), ['1.2 Series']);
    assert.deepEqual(titles(rows, plan.hereAt(rows, 0, 25)), ['1 Limits']);
    assert.deepEqual(titles(mixed, plan.hereAt(mixed, 0, 13)), ['1 Limits', 'Wide', 'Inside 1']);
    assert.deepEqual(plan.hereAt(rows, 1, 4), []);
  });

  test('a page is seen at 20 seconds', () => {
    const rec = { dwell: dwell(120, [[9, 19, 30], [20, 25, 19], [26, 26, 20], [120, 120, 65535]]) };
    assert.equal(plan.seenIn(rec, 9, 19), 11);
    assert.equal(plan.seenIn(rec, 20, 25), 0);
    assert.equal(plan.seenIn(rec, 20, 30), 1);
    assert.equal(plan.seenIn(rec, 1, 500), 13); // beyond the record there is nothing
    assert.equal(plan.seenIn(rec, -5, 9), 1);
    assert.equal(plan.seenIn(null, 1, 9), 0);
    assert.equal(plan.seenIn({}, 1, 9), 0);
    assert.equal(plan.SEEN, 20);
  });

  test('leftIn: the pages of a row still to read: not seen, and in no ticked part of it', () => {
    const rec = { done: { [K('1.1 Sequences')]: 500 }, dwell: dwell(120, [[20, 24, 60]]) };
    assert.equal(plan.leftIn(rec, rows, 0), 19); // 35 pages, less the 11 of 1.1, less the 5 seen
    assert.equal(plan.leftIn(rec, rows, 1), 0);
    assert.equal(plan.leftIn(rec, rows, 2), 6);
    assert.equal(plan.leftIn(rec, rows, 4), 36);
    assert.equal(plan.leftIn(null, rows, 4), 36);
  });
});

// ------------------------------------------------------------------ sums
describe('sums', () => {
  const rows = plan.rowsOf(CALC);

  test('nothing read: of the rows that are counted none; every page of the list is left', () => {
    assert.deepEqual(plan.sums(null, rows, 1), { read: 0, of: 7, left: 112, pages: 112 });
    assert.deepEqual(plan.sums(null, rows, 0), { read: 0, of: 4, left: 112, pages: 112 });
    assert.deepEqual(plan.sums(null, [], 0), { read: 0, of: 0, left: 0, pages: 0 });
  });

  test('ticked rows are read, and their pages are not left', () => {
    const done = plan.tick({ done: {} }, rows, plan.find(rows, K('1 Limits')), 500);
    assert.deepEqual(plan.sums({ done }, rows, 1), { read: 3, of: 7, left: 77, pages: 112 });
    assert.deepEqual(plan.sums({ done }, rows, 0), { read: 1, of: 4, left: 77, pages: 112 });
  });

  test('the pages left do not go by the depth of the list: a section ticked is read, also where only chapters are shown', () => {
    const done = plan.tick({ done: {} }, rows, plan.find(rows, K('1.1 Sequences')), 500);
    assert.deepEqual(plan.sums({ done }, rows, 1), { read: 1, of: 7, left: 101, pages: 112 });
    assert.deepEqual(plan.sums({ done }, rows, 0), { read: 0, of: 4, left: 101, pages: 112 });
    assert.equal(plan.lines({ done }, rows, 0)[0].left, 24); // … as the row of its chapter says
  });

  test('pages that have lain open 20 seconds are not left either', () => {
    const rec = { done: {}, dwell: dwell(120, [[1, 8, 99], [9, 19, 30], [20, 25, 19]]) };
    assert.deepEqual(plan.sums(rec, rows, 1), { read: 0, of: 7, left: 101, pages: 112 }); // the front matter was never counted
  });

  test('the pages a chapter has before its first section are left until the chapter is read', () => {
    const one = plan.tick({ done: {} }, rows, plan.find(rows, K('2.1 Rules')), 500);
    assert.equal(plan.sums({ done: one }, rows, 1).left, 112 - 14);
    const both = plan.tick({ done: one }, rows, plan.find(rows, K('2.2 Chains')), 500);
    assert.equal(plan.sums({ done: both }, rows, 1).left, 112 - 36); // pages 44 and 45 with them
    assert.equal(plan.sums({ done: both }, rows, 1).read, 2);
    assert.equal(plan.sums({ done: both }, rows, 0).read, 1);
  });

  test('a page two rows share counts once, for the later of them', () => {
    const shared = plan.rowsOf({ pages: 60, outline: [E('2 Vectors', 30), E('2.1 Definitions', 30, 1), E('2.2 Examples', 30, 1), E('2.3 Norms', 31, 1), E('3 Matrices', 40)] });
    assert.deepEqual(plan.sums(null, shared, 1), { read: 0, of: 4, left: 31, pages: 31 });
    const first = plan.tick({ done: {} }, shared, plan.find(shared, K('2.1 Definitions')), 500);
    assert.equal(plan.sums({ done: first }, shared, 1).left, 31); // page 30 is still 2.2's
    const second = plan.tick({ done: {} }, shared, plan.find(shared, K('2.2 Examples')), 500);
    assert.equal(plan.sums({ done: second }, shared, 1).left, 30);
  });

  test('a hand-made part lies across the outline: not ticked, its pages are left whatever the chapters say', () => {
    const mixed = plan.rowsOf(CALC, { own: [{ k: 'own:x', title: 'Revision', from: 100, to: 115 }] });
    const done = plan.tick({ done: {} }, mixed, plan.find(mixed, K('3 Integrals')), 500);
    assert.equal(plan.sums({ done }, mixed, 1).left, 112 - 30 + 10); // pages 100 … 109 are asked for again
    const both = plan.tick({ done }, mixed, plan.find(mixed, 'own:x'), 500);
    assert.equal(plan.sums({ done: both }, mixed, 1).left, 112 - 30); // 110 … 115 are still the Answers'
    assert.equal(plan.sums({ done: both }, mixed, 1).of, 8);
    // … and where no chapter has them, they are in the list for the part alone
    const front = plan.rowsOf(CALC, { own: [{ k: 'own:f', title: 'Front', from: 1, to: 8 }] });
    assert.deepEqual(plan.sums(null, front, 1), { read: 0, of: 8, left: 120, pages: 120 });
    assert.equal(plan.sums({ done: { 'own:f': 500 } }, front, 1).left, 112);
  });

  test('seconds: a row has its own and those of all that is under it', () => {
    const per = { [K('1 Limits')]: 40, [K('1.1 Sequences')]: 600, [K('1.3 Tests')]: 60, [K('2.2 Chains')]: 5, 'o:deadbeef.0': 999 };
    assert.deepEqual(plan.secsAll({ per }, rows), [700, 600, 0, 60, 5, 0, 5, 0, 0]);
    assert.equal(plan.secsIn({ per }, rows, 0), 700);
    assert.deepEqual(plan.secsAll(null, rows), [0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const deep = plan.rowsOf({ pages: 400, outline: [E('I', 21), E('1', 25, 1), E('1.1', 25, 2), E('1.1.1', 26, 3), E('II', 167)] });
    assert.deepEqual(plan.secsAll({ per: { [K('1.1.1')]: 7, [K('1')]: 1 } }, deep), [8, 8, 7, 7, 0]);
  });

  test('lines: all a list shows of each row', () => {
    const rec = { done: { [K('1.1 Sequences')]: 500 }, due: { [K('1.2 Series')]: 510, [K('Answers')]: 'soon' }, per: { [K('1.2 Series')]: 90 }, dwell: dwell(120, [[20, 24, 60]]) };
    const all = plan.lines(rec, rows, 1);
    assert.deepEqual(all.map((l) => l.i), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual({ ...all[2], row: all[2].row.title }, { i: 2, row: '1.2 Series', done: false, due: 510, secs: 90, pages: 11, seen: 5, left: 6 });
    assert.deepEqual({ ...all[0], row: all[0].row.title }, { i: 0, row: '1 Limits', done: false, due: null, secs: 90, pages: 35, seen: 5, left: 19 });
    assert.deepEqual({ ...all[1], row: all[1].row.title }, { i: 1, row: '1.1 Sequences', done: true, due: null, secs: 0, pages: 11, seen: 0, left: 0 });
    assert.equal(all[8].due, null);
    assert.deepEqual(plan.lines(rec, rows, 0).map((l) => l.row.title), ['1 Limits', '2 Derivatives', '3 Integrals', 'Answers']);
  });

  test('listOf: the list as it stands on the page, in one go: the rows of the record\'s depth, what stands beside each, the line over them', () => {
    const rec = frozen({ deep: null, done: { [K('1.1 Sequences')]: 500 }, per: { [K('1.2 Series')]: 90 }, dwell: dwell(120, [[20, 24, 60]]) });
    const v = plan.listOf(rec, rows, 150);
    assert.deepEqual(v.rows, rows); // (of itself the list shows the chapters with their sections: here that is every row)
    assert.deepEqual(v.done, [false, true, false, false, false, false, false, false, false]);
    assert.deepEqual(v.secs, [90, 0, 90, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(v.seen, [5 / 35, 0, 5 / 11, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual([v.parts, v.read, v.pagesLeft, v.secsLeft, v.deep, v.deepMax], [7, 1, 96, 14400, 1, 1]);
    assert.equal(say.header({ read: v.read, of: v.parts, left: v.pagesLeft, secs: v.secsLeft }), '1 of 7 read · 96 pages left · about 4 h');
    const chapters = plan.listOf({ ...rec, deep: 0 }, rows, 150);
    assert.deepEqual(chapters.rows.map((r) => r.title), ['1 Limits', '2 Derivatives', '3 Integrals', 'Answers']);
    assert.deepEqual(chapters.rows.map((r) => r.i), [0, 4, 7, 8]); // (a row keeps its place among all rows: i is not its place among those shown)
    assert.deepEqual(chapters.secs, [90, 0, 0, 0]); // (what was read in a section that is not shown counts for its chapter)
    assert.deepEqual(chapters.done, [false, false, false, false]);
    assert.deepEqual([chapters.parts, chapters.read, chapters.pagesLeft, chapters.deep, chapters.deepMax], [4, 0, 96, 0, 1]);
    // all sections of a chapter ticked, and only chapters shown: the chapter is read
    const both = { deep: 0, done: { [K('2.1 Rules')]: 1, [K('2.2 Chains')]: 2 } };
    assert.deepEqual(plan.listOf(both, rows, 150).done, [false, true, false, false]);
    assert.deepEqual(plan.listOf(null, [], 150), { rows: [], done: [], secs: [], seen: [], parts: 0, read: 0, pagesLeft: 0, secsLeft: 0, deep: 0, deepMax: 0 });
    assert.equal(plan.listOf(rec, rows).secsLeft, 0); // (no pace told: no time)
    assert.equal(plan.listOf(rec, rows, NaN).secsLeft, 0);
    // every page seen and nothing ticked: no pages are left, and still nothing is read
    const seen = plan.listOf({ dwell: dwell(120, [[1, 120, 20]]) }, rows, 150);
    assert.deepEqual([seen.parts, seen.read, seen.pagesLeft, seen.secsLeft], [7, 0, 0, 0]);
  });

  test('placeOf: where in that list the reader is at a page', () => {
    assert.equal(plan.placeOf(null, rows, 25), 2); // 1.2 Series, the third row of the list
    assert.equal(plan.placeOf({ deep: 0 }, rows, 25), 0); // … and in a list of chapters, 1 Limits
    assert.equal(plan.placeOf({ deep: 0 }, rows, 100), 2); // 3 Integrals is the third chapter (and row 7 of all)
    assert.equal(plan.placeOf(null, rows, 44), 4); // the pages a chapter has before its first section
    assert.equal(plan.placeOf(null, rows, 3), -1); // front matter
    assert.equal(plan.placeOf(null, rows, 500), -1);
    assert.equal(plan.placeOf(null, [], 3), -1);
    const own = plan.rowsOf({ pages: 50 }, { own: [{ k: 'own:a', title: 'A', from: 5, to: 9 }, { k: 'own:b', title: 'B', from: 7, to: 7 }] });
    assert.equal(plan.placeOf(null, own, 7), 1); // no outline: the smallest hand-made part with the page
    const deep = plan.rowsOf({ pages: 400, outline: [E('I', 21), E('1', 25, 1), E('1.1', 25, 2), E('1.1.1', 26, 3), E('II', 167)] });
    assert.deepEqual([null, 0, 1, 2, 3].map((d) => plan.placeOf({ deep: d }, deep, 30)), [1, 0, 1, 3, 3]); // 1.1.1 has the page
    for (const d of [null, 0, 1, 3]) for (const p of [1, 21, 25, 26, 30, 166, 167, 400]) {
      const v = plan.listOf({ deep: d }, deep, 0);
      const at = plan.placeOf({ deep: d }, deep, p);
      assert.equal(at < 0 ? null : v.rows[at].from <= p && p <= v.rows[at].to, at < 0 ? null : true, `depth ${d}, page ${p}`);
    }
  });
});

// ------------------------------------------------------------------ dates
describe('dates', () => {
  const three = plan.rowsOf({ pages: 60, outline: [E('a', 1), E('b', 11), E('c', 31)] }); // 10, 20 and 30 pages

  test('by the pages read so far: an even number a day, today among the days, the last row on the last day', () => {
    assert.deepEqual(plan.spreadDates(null, three, 0, 100, 105), { [K('a')]: 100, [K('b')]: 102, [K('c')]: 105 });
    assert.deepEqual(plan.spreadDates(null, three, 0, 100, 159), { [K('a')]: 109, [K('b')]: 129, [K('c')]: 159 }); // a page a day
    assert.deepEqual(plan.spreadDates(null, three, 0, 100, 101), { [K('a')]: 100, [K('b')]: 100, [K('c')]: 101 });
  });

  test('all on one day where the last day is today, or has gone by', () => {
    assert.deepEqual(plan.spreadDates(null, three, 0, 100, 100), { [K('a')]: 100, [K('b')]: 100, [K('c')]: 100 });
    assert.deepEqual(plan.spreadDates(null, three, 0, 100, 90), { [K('a')]: 100, [K('b')]: 100, [K('c')]: 100 });
  });

  test('what is ticked gets no date, and the rest shares the days', () => {
    const rec = { done: { [K('b')]: 90 } };
    assert.deepEqual(plan.spreadDates(rec, three, 0, 100, 103), { [K('a')]: 100, [K('c')]: 103 });
    assert.deepEqual(plan.spreadDates({ done: { [K('a')]: 1, [K('b')]: 1, [K('c')]: 1 } }, three, 0, 100, 103), {});
    assert.deepEqual(plan.spreadDates(null, [], 0, 100, 103), {});
  });

  test('the rows that get dates are those counted at the depth of the list', () => {
    const rows = plan.rowsOf(CALC);
    const chapters = plan.spreadDates(null, rows, 0, 100, 111);
    assert.deepEqual(Object.keys(chapters), [K('1 Limits'), K('2 Derivatives'), K('3 Integrals'), K('Answers')]);
    assert.deepEqual(Object.values(chapters), [103, 107, 110, 111]); // 35, 36, 30 and 11 of 112 pages, over 12 days
    const sections = plan.spreadDates(null, rows, 1, 100, 111);
    assert.deepEqual(Object.keys(sections), [K('1.1 Sequences'), K('1.2 Series'), K('1.3 Tests'), K('2.1 Rules'), K('2.2 Chains'), K('3 Integrals'), K('Answers')]);
    assert.deepEqual(Object.values(sections), [101, 102, 103, 105, 107, 110, 111]);
    // without a depth it is the record's own, or what the list has of itself
    assert.deepEqual(plan.spreadDates({ deep: 0 }, rows, null, 100, 111), chapters);
    assert.deepEqual(plan.spreadDates(null, rows, null, 100, 111), sections);
    // a depth as the record keeps it: 2 and 3 both say everything, and one deeper than the list goes is held to it
    assert.deepEqual(plan.spreadDates(null, rows, 3, 100, 111), sections);
    assert.deepEqual(plan.spreadDates(null, rows, 2, 100, 111), sections);
    const four = plan.rowsOf({ pages: 400, outline: [E('I', 21), E('1', 25, 1), E('1.1', 25, 2), E('1.1.1', 26, 3), E('II', 167)] });
    assert.deepEqual(Object.keys(plan.spreadDates(null, four, 2, 100, 109)), [K('1.1.1'), K('II')]);
    assert.deepEqual(plan.spreadDates(null, four, 2, 100, 109), plan.spreadDates(null, four, 3, 100, 109));
  });

  test('a row that shares its only page with the next has the day on which that page is reached', () => {
    const shared = plan.rowsOf({ pages: 40, outline: [E('a', 1), E('b', 21), E('c', 21), E('d', 31)] });
    assert.deepEqual(plan.spreadDates(null, shared, 0, 100, 103), { [K('a')]: 101, [K('b')]: 102, [K('c')]: 102, [K('d')]: 103 });
  });

  test('days that are no numbers give no dates', () => {
    assert.deepEqual(plan.spreadDates(null, three, 0, NaN, 105), {});
    assert.deepEqual(plan.spreadDates(null, three, 0, 100, undefined), {});
  });
});

// ------------------------------------------------------------------ any outline at all
// Outlines made by chance, tidy ones and wild ones, with entries without a page, pages outside the book, depths that
// jump, the same title many times, hand-made parts anywhere, from left to right and from right to left: what the rows
// promise must hold for every one of them.
describe('any outline at all', () => {
  /** A random source that can be replayed (mulberry32). */
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function book(seed) {
    const r = rng(seed);
    const P = 1 + Math.floor(r() * (seed % 7 ? 300 : 40));
    const n = Math.floor(r() * (seed % 11 ? 30 : 120));
    const tidy = r() < 0.5;
    const outline = [];
    let page = 1 + Math.floor(r() * 5);
    let depth = 0;
    for (let i = 0; i < n; i++) {
      depth = Math.min(3, Math.max(0, depth + Math.floor(r() * 4) - 1));
      if (tidy) page = Math.min(P, page + Math.floor(r() * 9) * (r() < 0.3 ? 0 : 1));
      else page = Math.floor(r() * (P + 6)) - 2;
      outline.push({ title: r() < 0.2 ? 'Exercises' : `t${Math.floor(r() * 50)}`, page: r() < 0.08 ? null : page, depth: r() < 0.05 ? 9 : depth });
    }
    const own = [];
    for (let i = 0; i < Math.floor(r() * 4); i++) own.push({ k: `own:${i}`, title: `own ${i}`, from: Math.floor(r() * (P + 4)), to: Math.floor(r() * (P + 4)) });
    const meta = { pages: P, outline, ...(r() < 0.3 ? { rtl: true } : {}) };
    const rec = { own, done: {}, dwell: new Uint16Array(P) };
    const rows = plan.rowsOf(meta, rec);
    for (const row of rows) if (r() < 0.2) rec.done = plan.tick(rec, rows, row.i, 77);
    for (let p = 0; p < P; p++) if (r() < 0.3) rec.dwell[p] = 25;
    return { meta, rec, rows, P, rtl: !!meta.rtl, r };
  }
  const SEEDS = 400;
  const each = (f) => {
    for (let seed = 1; seed <= SEEDS; seed++) f(book(seed), `seed ${seed}`);
  };

  test('every row: whole pages inside the book, from ≤ to, end on the far side, one page more at most to hand on', () => {
    each(({ rows, P, rtl }, name) => {
      rows.forEach((r, i) => {
        assert.equal(r.i, i, name);
        assert.ok(Number.isInteger(r.from) && Number.isInteger(r.to) && Number.isInteger(r.end), name);
        assert.ok(r.from >= 1 && r.from <= r.to && r.to <= P && r.end >= 1 && r.end <= P, `${name}: row ${i} ${r.from}–${r.to} end ${r.end} of ${P}`);
        assert.ok(r.own || (rtl ? r.end <= r.from : r.end >= r.to), `${name}: row ${i} end`);
        const h = plan.handPages(r);
        assert.ok(h.from <= r.from && h.to >= r.to && h.to - h.from <= r.to - r.from + 1, `${name}: row ${i} hands on`);
        assert.ok(r.depth >= 0 && r.depth <= 3, name);
      });
      assert.equal(new Set(rows.map((r) => r.k)).size, rows.length, `${name}: keys`);
    });
  });

  test('the tree: a row comes after the row it is under, is one deeper, lies inside it, and hands on nothing that row does not', () => {
    each(({ rows, rtl }, name) => {
      for (const r of rows) {
        if (r.own) assert.deepEqual([r.depth, r.up, r.kids, r.end], [0, -1, [], rtl ? r.from : r.to], name);
        for (const k of r.kids) assert.equal(rows[k].up, r.i, name);
        if (r.up < 0) {
          assert.equal(r.depth, 0, name);
          continue;
        }
        const u = rows[r.up];
        assert.ok(r.up < r.i && u.depth === r.depth - 1 && u.kids.includes(r.i), name);
        assert.ok(r.from >= u.from && r.to <= u.to, `${name}: row ${r.i} ${r.from}–${r.to} in ${u.from}–${u.to}`);
        assert.ok(plan.handPages(r).from >= plan.handPages(u).from && plan.handPages(r).to <= plan.handPages(u).to, name);
      }
    });
  });

  test('rows of one level under one row share no page, but for those that begin on one page; and they leave no page out after the first of them', () => {
    each(({ rows, rtl }, name) => {
      const start = (r) => (rtl ? r.to : r.from);
      const groups = new Map();
      for (const r of rows) if (!r.own) groups.set(r.up, [...(groups.get(r.up) || []), r]);
      for (const g of groups.values()) {
        for (const a of g) {
          for (const b of g) {
            if (a.i >= b.i) continue;
            const share = Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from) + 1);
            if (start(a) === start(b)) assert.ok(share === 1 && a.from === a.to, `${name}: rows ${a.i} and ${b.i} begin on one page`);
            else assert.ok(share === 0 || (share === 1 && plan.under(rows, a.i).concat(plan.under(rows, b.i)).some((j) => [start(a), start(b)].includes(rows[j].at))), `${name}: rows ${a.i} and ${b.i}`);
          }
        }
      }
      for (const r of rows) {
        if (!r.kids.length) continue;
        const have = new Set();
        for (const k of r.kids) for (let p = rows[k].from; p <= rows[k].to; p++) have.add(p);
        const first = rtl ? Math.max(...r.kids.map((k) => rows[k].to)) : Math.min(...r.kids.map((k) => rows[k].from));
        for (let p = r.from; p <= r.to; p++) if (rtl ? p <= first : p >= first) assert.ok(have.has(p), `${name}: page ${p} of row ${r.i}`);
      }
    });
  });

  test('rowAt finds a row exactly where one has the page, and none under it has the page too', () => {
    each(({ rows, P }, name) => {
      for (let p = 1; p <= P; p++) {
        const holders = rows.filter((r) => r.from <= p && p <= r.to);
        const i = plan.rowAt(rows, p);
        assert.equal(i >= 0, holders.length > 0, `${name}: page ${p}`);
        if (i < 0) continue;
        assert.ok(rows[i].from <= p && p <= rows[i].to, name);
        if (rows[i].own) assert.ok(holders.every((h) => h.own), name);
        else assert.ok(!rows[i].kids.some((k) => rows[k].from <= p && p <= rows[k].to), `${name}: page ${p}`);
        const at = plan.rowsAt(rows, p);
        assert.ok(at.filter((j) => !rows[j].own).length <= 1 && holders.filter((h) => h.own).every((h) => at.includes(h.i)), name);
      }
    });
  });

  test('the sums count every page of the list once, at every depth; the list of itself is short or one level deep', () => {
    each(({ rows, rec }, name) => {
      const all = new Set();
      for (const r of rows) for (let p = r.from; p <= r.to; p++) all.add(p);
      for (let deep = 0; deep <= 3; deep++) {
        const s = plan.sums(rec, rows, deep);
        const leaves = plan.leavesAt(rows, deep);
        const shown = plan.shown(rows, deep);
        assert.equal(s.pages, all.size, `${name} at ${deep}`);
        assert.ok(s.of === leaves.length && s.read <= s.of && s.left <= s.pages, name);
        assert.ok(leaves.every((i) => shown.includes(i)), name);
        assert.ok(shown.every((i) => leaves.includes(i) || rows[i].kids.some((k) => shown.includes(k))), name);
      }
      assert.ok(plan.autoDeep(rows) === 0 || plan.shown(rows, 1).length <= plan.AUTO_MOST, name);
    });
  });

  test('dates: one for every open row that is counted, within the days given, never going back, the last on the last day', () => {
    each(({ rows, rec, rtl }, name) => {
      const deep = plan.deepOf(rec, rows);
      const done = plan.doneAll(rec, rows);
      const last = (i) => (rtl ? -rows[i].from : rows[i].to);
      const open = plan.leavesAt(rows, deep).filter((i) => !done[i]).sort((x, y) => last(x) - last(y));
      for (const [a, b] of [[100, 100], [100, 101], [100, 130], [100, 465], [100, 90]]) {
        const due = plan.spreadDates(rec, rows, deep, a, b, rtl);
        assert.equal(Object.keys(due).length, open.length, name);
        let before = a;
        open.forEach((i, n) => {
          const d = due[rows[i].k];
          assert.ok(Number.isInteger(d) && d >= before && d <= Math.max(a, b), `${name}: ${d} after ${before}`);
          before = d;
          if (n === open.length - 1) assert.equal(d, Math.max(a, b), name);
        });
      }
    });
  });

  test('ticking a row ticks all under it and unticks nothing; unticking it clears it, all under it and all above it, and nothing else', () => {
    each(({ rows, rec, r }, name) => {
      if (!rows.length) return;
      const i = Math.floor(r() * rows.length);
      const before = plan.doneAll(rec, rows);
      const ticked = plan.tick(rec, rows, i, 500);
      const after = plan.doneAll({ done: ticked }, rows);
      const sub = new Set([i, ...plan.under(rows, i)]);
      const ups = new Set(plan.above(rows, i));
      assert.ok([...sub].every((j) => after[j]) && rows.every((x, j) => !before[j] || after[j]), name);
      assert.ok(Object.keys(ticked).every((k) => k in rec.done || sub.has(plan.find(rows, k))), name); // (no tick but on it and under it)
      assert.ok(Object.keys(rec.done).every((k) => ticked[k] === rec.done[k]), name); // (what was ticked keeps its day)
      const then = plan.doneAll({ done: plan.untick({ done: ticked }, rows, i) }, rows);
      assert.ok([...sub, ...ups].every((j) => !then[j]), name);
      assert.ok(rows.every((x, j) => sub.has(j) || ups.has(j) || then[j] === after[j]), name);
    });
  });
});

// ------------------------------------------------------------------ a textbook of real size
// The outline of the long book the app is tried with (tests/app/make/make-textbook.swift, made into fixture-textbook.pdf:
// 640 pages, 324 entries on three levels). It is built here the way that script builds it; read from the PDF by pdf.js
// (js/pdfdoc.js: readOutline) it comes out the same, entry for entry. A chapter and its first section begin on one
// page, and two titles come back in every section.
describe('a textbook of real size', () => {
  function textbook() {
    const chapters = ['Vectors and the Geometry of Space', 'Vector-Valued Functions', 'Partial Derivatives', 'Multiple Integrals', 'Line Integrals', "Green's Theorem", 'Surface Integrals', 'The Divergence Theorem', "Stokes' Theorem", 'Differential Forms', 'Curvilinear Coordinates', 'Extrema and Lagrange Multipliers', "Taylor's Theorem in Several Variables", 'The Implicit Function Theorem', 'Fourier Series and Heat Flow', 'Potential Theory'];
    const kinds = ['Definitions and First Examples', 'Limits and Continuity', 'The Chain Rule Revisited', 'Worked Problems', 'Applications to Mechanics', 'A Proof of the Main Theorem'];
    const M = (1n << 64n) - 1n;
    let seed = 88172645463325252n;
    const rnd = (n) => {
      seed ^= (seed << 13n) & M;
      seed ^= seed >> 7n;
      seed ^= (seed << 17n) & M;
      return Number(seed % BigInt(n));
    };
    const outline = [];
    let count = 2; // a title page and its back
    const add = (title, depth) => outline.push({ title, page: count + 1, depth });
    add('Contents', 0);
    count += 6;
    add('Preface', 0);
    count += 8;
    chapters.forEach((name, c) => {
      add(`${c + 1}  ${name}`, 0);
      kinds.forEach((kind, k) => {
        add(`${c + 1}.${k + 1}  ${kind}`, 1);
        const long = 4 + rnd(4);
        for (let i = 0; i < long; i++) {
          if (i === 1) add('Remarks on Notation', 2);
          if (i === 3) add('Further Examples', 2);
          count++;
        }
      });
      add(`Exercises for Chapter ${c + 1}`, 1);
      count += 2;
    });
    add('Answers to Odd-Numbered Exercises', 0);
    count = Math.max(count, 628);
    add('Index', 0);
    count = Math.max(count, 640);
    return { id: 'fx', pages: count, outline };
  }
  const BOOK = textbook();
  const rows = plan.rowsOf(BOOK);
  const CH1 = plan.keyOf('1  Vectors and the Geometry of Space');
  const S12 = plan.keyOf('1.2  Limits and Continuity');
  const at = (k) => plan.find(rows, k);
  const PACE = 150; // seconds a page, as study.js has it while nothing is known of how this reader reads
  const head = (rec, deep) => {
    const s = plan.sums(rec, rows, deep);
    return say.header({ ...s, secs: s.left * PACE });
  };

  test('640 pages, 324 rows: 20 chapters, 112 sections, 192 below them; the list shows chapters with their sections', () => {
    assert.equal(BOOK.pages, 640);
    assert.equal(BOOK.outline.length, 324);
    assert.deepEqual([0, 1, 2].map((d) => rows.filter((r) => r.depth === d).length), [20, 112, 192]);
    assert.equal(plan.autoDeep(rows), 1);
    assert.deepEqual(plan.levels(rows), [0, 1, 3]);
    assert.deepEqual([0, 1, 3].map((d) => [plan.shown(rows, d).length, plan.leavesAt(rows, d).length]), [[20, 20], [132, 116], [324, 212]]);
  });

  test('the first chapter: it and its first section begin on page 17; what is below a chapter takes its neighbour\'s first page along', () => {
    assert.deepEqual(brief(rows.slice(0, 9)), [
      ['Contents', 3, 8, 8, 0, -1],
      ['Preface', 9, 16, 16, 0, -1],
      ['1  Vectors and the Geometry of Space', 17, 49, 49, 0, -1],
      ['1.1  Definitions and First Examples', 17, 20, 21, 1, 2],
      ['Remarks on Notation', 18, 19, 20, 2, 3],
      ['Further Examples', 20, 20, 21, 2, 3],
      ['1.2  Limits and Continuity', 21, 27, 28, 1, 2],
      ['Remarks on Notation', 22, 23, 24, 2, 6],
      ['Further Examples', 24, 27, 28, 2, 6],
    ]);
    assert.deepEqual(brief([rows[21], rows[22], rows[322], rows[323]]), [
      ['Exercises for Chapter 1', 48, 49, 49, 1, 2],
      ['2  Vector-Valued Functions', 50, 83, 83, 0, -1],
      ['Answers to Odd-Numbered Exercises', 583, 628, 628, 0, -1],
      ['Index', 629, 640, 640, 0, -1],
    ]);
  });

  test('a title that comes back 96 times has 96 keys', () => {
    const again = rows.filter((r) => r.title === 'Remarks on Notation');
    assert.equal(again.length, 96);
    assert.deepEqual([again[0].k, again[1].k, again[95].k], ['o:80e91167.0', 'o:80e91167.1', 'o:80e91167.95']);
    assert.equal(new Set(rows.map((r) => r.k)).size, 324);
  });

  test('the title page and its back belong to no row; page 17 is the section\'s, and the chapter\'s in a list of chapters', () => {
    const none = [];
    for (let p = 1; p <= BOOK.pages; p++) if (plan.rowAt(rows, p) < 0) none.push(p);
    assert.deepEqual(none, [1, 2]);
    assert.equal(rows[plan.rowAt(rows, 17)].title, '1.1  Definitions and First Examples');
    assert.equal(rows[plan.rowAt(rows, 18)].k, 'o:80e91167.0');
    assert.deepEqual(titles(rows, plan.hereAt(rows, 1, 18)), ['1.1  Definitions and First Examples']);
    assert.deepEqual(titles(rows, plan.hereAt(rows, 0, 18)), ['1  Vectors and the Geometry of Space']);
  });

  test('the line over the list: nothing read, a chapter ticked, one of its sections unticked again', () => {
    let rec = { done: {} };
    assert.equal(head(rec, 1), '0 of 116 read · 638 pages left · about 27 h');
    assert.equal(head(rec, 0), '0 of 20 read · 638 pages left · about 27 h');
    assert.equal(head(rec, 3), '0 of 212 read · 638 pages left · about 27 h');

    rec = { done: plan.tick(rec, rows, at(CH1), 20811) };
    assert.equal(Object.keys(rec.done).length, 20); // the chapter, six sections with two parts each, the exercises
    assert.equal(head(rec, 1), '7 of 116 read · 605 pages left · about 25 h'); // pages 17–49 are 33
    assert.equal(head(rec, 0), '1 of 20 read · 605 pages left · about 25 h');

    const before = Object.keys(rec.done);
    rec = { done: plan.untick(rec, rows, at(S12)) };
    assert.deepEqual(before.filter((k) => !(k in rec.done)), [CH1, S12, 'o:80e91167.1', 'o:34320268.1']);
    assert.equal(head(rec, 1), '6 of 116 read · 612 pages left · about 26 h'); // pages 21–27 are 7
    assert.equal(head(rec, 0), '0 of 20 read · 612 pages left · about 26 h');
    assert.equal(head(rec, 3), '11 of 212 read · 612 pages left · about 26 h');
    const line = plan.lines(rec, rows, 0)[2];
    assert.deepEqual([line.row.title, line.done, line.pages, line.left], ['1  Vectors and the Geometry of Space', false, 33, 7]);
  });

  test('dates over eight weeks: a date for each of the 110 sections still open, by pages', () => {
    const rec = { done: plan.untick({ done: plan.tick(null, rows, at(CH1), 20811) }, rows, at(S12)) };
    const due = plan.spreadDates(rec, rows, 1, 20811, 20811 + 55);
    assert.equal(Object.keys(due).length, 110);
    assert.equal(due[plan.keyOf('Contents')], 20811); // page 6 of 612, at 612 / 56 pages a day
    assert.equal(due[plan.keyOf('Preface')], 20812); // page 14
    assert.equal(due[S12], 20812); // page 21
    assert.equal(due[plan.keyOf('Index')], 20811 + 55);
    assert.equal(due[CH1], undefined);
    assert.equal(due[plan.keyOf('1.1  Definitions and First Examples')], undefined);
  });

  test('time read on page 18 shows in its part, its section and its chapter', () => {
    const rec = { done: {}, per: { 'o:80e91167.0': 25, [plan.keyOf('Preface')]: 4 } };
    const secs = plan.secsAll(rec, rows);
    assert.deepEqual([secs[1], secs[2], secs[3], secs[4], secs[5], secs[6]], [4, 25, 25, 25, 0, 0]);
  });
});
