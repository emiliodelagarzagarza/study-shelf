// What js/study/cards.js promises, put to the test: what counts as a card, the sentence a word is blanked out of, the
// order of a sitting, and where a box of a page falls in its picture.
//
//   node --test "tests/study/*.test.mjs"
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { GAP, cardEmpty, cardWhole, clozeOf, requeue, countsOf, dueNow, dueOf, isNew, lineOf, queueOf, sideEmpty, snipFrame } from '../../js/study/cards.js';
import { newSched, review } from '../../js/study/schedule.js';

const T = 20811; // 2026-12-24
/** x, and everything in it, made unchangeable: whoever writes to it now throws. */
function frozen(x) {
  if (x && typeof x === 'object') {
    Object.values(x).forEach(frozen);
    Object.freeze(x);
  }
  return x;
}
/** A card made ten days ago, never rated, with words on both sides. */
const card = (id, o = {}) => ({ id, book: 'b1', page: 1, made: 0, day: T - 10, front: { t: `q ${id}`, pic: false }, back: { t: `a ${id}`, pic: false }, box: null, sched: newSched(), log: [], off: false, ...o });
/** … and one that was rated, due on `due`. */
const rated = (id, due, o = {}) => card(id, { sched: { ...review(newSched(), 3, due - 2), due }, ...o });
const ids = (list) => list.map((c) => c.id).join(' ');
const CARDS = frozen([
  rated('d1', T - 3),
  rated('d2', T),
  rated('d3', T - 3, { day: T - 20 }),
  rated('d4', T),
  rated('d5', T),
  rated('d6', T),
  rated('l1', T + 4),
  rated('l2', T + 1),
  card('n1', { day: T - 1 }),
  card('n2', { day: T }),
  card('n3', { day: T - 5 }),
  card('n4', { day: T - 1 }),
  card('n5', { day: T - 1 }),
  card('off', { off: true, day: T - 5 }),
  card('half', { back: { t: '', pic: false }, day: T - 5 }),
  rated('o2', T - 1, { book: 'b2' }),
  card('pic', { front: { t: '', pic: true }, day: T - 2 }),
]);
const by = (id) => CARDS.find((c) => c.id === id);

// ------------------------------------------------------------------ what a card holds
describe('what a card holds', () => {
  test('a side is empty without words and without a picture', () => {
    assert.equal(sideEmpty({ t: '', pic: false }), true);
    assert.equal(sideEmpty({ t: ' \n ', pic: false }), true);
    assert.equal(sideEmpty({ t: '', pic: true }), false);
    assert.equal(sideEmpty({ t: 'x', pic: false }), false);
    assert.equal(sideEmpty(undefined), true);
  });
  test('empty: nothing on either side; whole: something on both', () => {
    assert.equal(cardEmpty(card('a', { front: { t: '', pic: false }, back: { t: ' ', pic: false } })), true);
    assert.equal(cardEmpty(by('half')), false);
    assert.equal(cardWhole(by('half')), false);
    assert.equal(cardWhole(by('pic')), true);
    assert.equal(cardWhole(by('n1')), true);
  });
  test('new until it is rated', () => {
    assert.equal(isNew(by('n1')), true);
    assert.equal(isNew(by('d1')), false);
  });
  test('in the daily review: due, or new and made before today', () => {
    assert.equal(dueNow(by('d1'), T), true);
    assert.equal(dueNow(by('d2'), T), true);
    assert.equal(dueNow(by('l2'), T), false);
    assert.equal(dueNow(by('l2'), T + 1), true);
    assert.equal(dueNow(by('n1'), T), true);
    assert.equal(dueNow(by('n2'), T), false); // (made today)
    assert.equal(dueNow(by('n2'), T + 1), true);
    assert.equal(dueNow(by('off'), T), false);
    assert.equal(dueNow(by('half'), T), false);
  });
  test('where a card stands', () => {
    assert.deepEqual(dueOf(by('d1'), T), { kind: 'due', days: -3 });
    assert.deepEqual(dueOf(by('d2'), T), { kind: 'due', days: 0 });
    assert.deepEqual(dueOf(by('l1'), T), { kind: 'later', days: 4 });
    assert.deepEqual(dueOf(by('n1'), T), { kind: 'new', days: 0 });
    assert.deepEqual(dueOf(by('n2'), T), { kind: 'new', days: 1 });
    assert.deepEqual(dueOf(by('off'), T), { kind: 'aside', days: 0 });
    assert.deepEqual(dueOf(by('half'), T), { kind: 'unfinished', days: 0 });
    assert.deepEqual(dueOf(card('x', { off: true, back: { t: '', pic: false } }), T), { kind: 'aside', days: 0 }); // (aside comes first)
  });
  test('counts', () => {
    assert.deepEqual(countsOf(CARDS, T), { all: 17, due: 12, aside: 1, unfinished: 1 });
    assert.deepEqual(countsOf([], T), { all: 0, due: 0, aside: 0, unfinished: 0 });
  });
  test('one line for a list', () => {
    assert.equal(lineOf(card('x', { front: { t: '  What is\n a  heap? ', pic: false } })), 'What is a heap?');
    assert.equal(lineOf(card('x', { front: { t: '', pic: true }, back: { t: 'answer', pic: false } })), 'answer');
    assert.equal(lineOf(card('x', { front: { t: '', pic: true }, back: { t: '', pic: true } })), '');
    const long = lineOf(card('x', { front: { t: 'x'.repeat(100), pic: false } }));
    assert.equal([...long].length, 80);
    assert.equal(long.endsWith('…'), true);
    assert.equal(lineOf(card('x', { front: { t: 'x'.repeat(80), pic: false } })), 'x'.repeat(80));
    assert.equal(lineOf(card('x', { front: { t: '𝑥'.repeat(100), pic: false } }), 10), `${'𝑥'.repeat(9)}…`); // (no half letters)
  });
});

// ------------------------------------------------------------------ the order of a sitting
describe('the order they are asked in', () => {
  test('daily: due first, the longest overdue first, then by the day made; then the new ones made before today', () => {
    assert.equal(ids(queueOf(CARDS, T)), 'd3 d1 o2 d5 d4 d6 d2 n3 pic n1 n5 n4');
  });
  test('left out: put aside, an empty side, new ones made today', () => {
    const q = ids(queueOf(CARDS, T)).split(' ');
    for (const id of ['off', 'half', 'n2', 'l1', 'l2']) assert.equal(q.includes(id), false, id);
  });
  test('the same all day, whatever order the cards come in', () => {
    assert.equal(ids(queueOf([...CARDS].reverse(), T)), ids(queueOf(CARDS, T)));
  });
  test('cards alike in everything stand in another order the next day', () => {
    assert.equal(ids(queueOf(CARDS, T + 1)), 'd3 d1 o2 d4 d5 d2 d6 l2 n3 pic n1 n5 n4 n2');
    assert.equal(ids(queueOf(CARDS, T + 2)), 'd3 d1 o2 d6 d5 d2 d4 l2 n3 pic n1 n5 n4 n2');
  });
  test('one book, or the books of a shelf', () => {
    assert.equal(ids(queueOf(CARDS, T, { book: 'b1' })), 'd3 d1 d5 d4 d6 d2 n3 pic n1 n5 n4');
    assert.equal(ids(queueOf(CARDS, T, { shelfBooks: ['b2'] })), 'o2');
    assert.equal(ids(queueOf(CARDS, T, { shelfBooks: new Set(['b1', 'b2']) })), ids(queueOf(CARDS, T)));
    assert.equal(ids(queueOf(CARDS, T, { shelfBooks: [] })), '');
    assert.equal(ids(queueOf(CARDS, T, { book: 'b2', shelfBooks: ['b1'] })), 'o2'); // (the book counts)
  });
  test('a drill: every card, the due ones first, then the new (today’s too), then the rest by when they are due', () => {
    assert.equal(ids(queueOf(CARDS, T, { book: 'b1', drill: true })), 'd3 d1 d5 d4 d6 d2 n3 pic n1 n5 n4 n2 l2 l1');
    const all = queueOf(CARDS, T, { drill: true });
    assert.equal(all.length, 15); // (17 less the one put aside and the unfinished one)
  });
  test('nothing handed in is changed, and no cards: no sitting', () => {
    assert.deepEqual(queueOf([], T), []);
    assert.doesNotThrow(() => queueOf(CARDS, T, { drill: true })); // (CARDS is frozen)
  });
  test('the cards themselves come back, not copies', () => {
    const q = queueOf(CARDS, T, { drill: true });
    assert.equal(q[0], by('d3'));
    assert.equal(q.every((c) => CARDS.includes(c)), true);
  });
  test('cards already cut down to the sitting (as Study hands them over) come in the same order', () => {
    // (the rule of the core's reviewPool: not put aside, and new from the day after or due)
    const pool = (day) => CARDS.filter((c) => !c.off && (c.sched.reps === 0 ? c.day < day : c.sched.due !== null && c.sched.due <= day));
    for (const day of [T, T + 1, T + 9]) assert.equal(ids(queueOf(pool(day), day)), ids(queueOf(CARDS, day)), String(day));
    assert.equal(ids(queueOf(CARDS.filter((c) => !c.off), T, { drill: true })), ids(queueOf(CARDS, T, { drill: true })));
    assert.equal(ids(queueOf(pool(T), T, { shelfBooks: new Set(['b2']) })), 'o2');
  });
  test('“Again”: back three cards on, or last', () => {
    const q = queueOf(CARDS, T);
    assert.equal(ids(requeue(q.slice(1), q[0])), 'd1 o2 d5 d3 d4 d6 d2 n3 pic n1 n5 n4');
    assert.equal(ids(requeue(q.slice(1, 3), q[0])), 'd1 o2 d3');
    assert.equal(ids(requeue([], q[0])), 'd3');
    assert.equal(ids(requeue(q.slice(1), q[0], 1)), 'd1 d3 o2 d5 d4 d6 d2 n3 pic n1 n5 n4');
    assert.equal(ids(requeue(q.slice(0, 5), q[1])), 'd3 o2 d5 d1 d4'); // (never twice in the row)
    const rest = frozen(q.slice(1));
    assert.doesNotThrow(() => requeue(rest, q[0]));
  });
});

// ------------------------------------------------------------------ a word blanked out of its sentence
const PAGE =
  [
    '3.2 Binary search trees',
    'A binary search tree is a rooted binary tree in which every node',
    'stores a key greater than all the keys in its left subtree and less',
    'than those in its right subtree. Searching such a tree takes time',
    'proportional to its height, e.g. O(log n) when the tree is bal-',
    'anced. In the worst case the height is n, as Fig. 3.4 shows.',
    'Rotations',
    'A rotation changes the shape of the tree but keeps the order of',
    'its keys. It was introduced by G. M. Adelson-Velsky and E. M.',
    'Landis in 1962. Is a rotation costly? No: it takes constant time.',
    '• left rotation at x',
    '• right rotation at y',
    '57',
  ].join('\n') + '\n';
/** The cloze of the n-th place `words` stand at in `text`. */
const blank = (text, words, nth = 0) => {
  let a = -1;
  for (let k = 0; k <= nth; k++) a = text.indexOf(words, a + 1);
  assert.notEqual(a, -1, `“${words}” is on the page`);
  return clozeOf(text, a, a + words.length);
};

describe('a word blanked out of its sentence', () => {
  test('the sentence around it, over the ends of lines', () => {
    assert.deepEqual(blank(PAGE, 'rooted binary tree'), {
      front: 'A binary search tree is a […] in which every node stores a key greater than all the keys in its left subtree and less than those in its right subtree.',
      back: 'rooted binary tree',
    });
  });
  test('the gap has one form, whatever stood there', () => {
    assert.equal(GAP, '[…]');
    assert.equal(blank(PAGE, 'A binary search tree').front.startsWith('[…] is a rooted'), true);
  });
  test('a heading above is no part of the sentence', () => {
    assert.equal(blank(PAGE, 'A binary search tree').front.includes('3.2'), false);
    assert.equal(blank(PAGE, 'shape of the tree').front, 'A rotation changes the […] but keeps the order of its keys.');
  });
  test('a word broken at the line’s end is whole again, on both sides', () => {
    assert.deepEqual(blank(PAGE, 'bal-\nanced'), { front: 'Searching such a tree takes time proportional to its height, e.g. O(log n) when the tree is […].', back: 'balanced' });
    assert.equal(blank(PAGE, 'O(log n)').front, 'Searching such a tree takes time proportional to its height, e.g. […] when the tree is balanced.');
  });
  test('e.g., Fig. and initials end no sentence', () => {
    assert.equal(blank(PAGE, 'worst case').front, 'In the […] the height is n, as Fig. 3.4 shows.');
    assert.equal(blank(PAGE, 'Landis').front, 'It was introduced by G. M. Adelson-Velsky and E. M. […] in 1962.');
  });
  test('a question mark does', () => {
    assert.equal(blank(PAGE, 'costly').front, 'Is a rotation […]?');
    assert.equal(blank(PAGE, 'constant time').front, 'No: it takes […].');
  });
  test('an entry of a list is a sentence of its own', () => {
    assert.equal(blank(PAGE, 'left rotation').front, '• […] at x');
  });
  test('words that are all of their sentence: the gap alone', () => {
    assert.deepEqual(blank(PAGE, 'Rotations'), { front: GAP, back: 'Rotations' });
    assert.deepEqual(blank(PAGE, 'Binary search trees'), { front: GAP, back: 'Binary search trees' });
    assert.deepEqual(blank(PAGE, '57'), { front: GAP, back: '57' });
    assert.deepEqual(clozeOf('Heap', 0, 4), { front: GAP, back: 'Heap' });
  });
  test('no space between the gap and the full stop', () => {
    assert.equal(blank('A max-heap is called a heap.\n', 'heap', 1).front, 'A max-heap is called a […].');
  });
  test('a long sentence is cut between words, 220 letters either side', () => {
    const long = `It is a truth universally acknowledged, ${'that a single man in possession of a good fortune, '.repeat(9)}must be in want of a wife, ${'however little known the feelings or views of such a man may be, '.repeat(6)}and so on.`;
    const { front } = blank(long, 'wife');
    assert.equal(front.startsWith('… a single man in possession'), true);
    assert.equal(front.endsWith('however little known …'), true);
    assert.equal(front.includes('want of a […], however'), true);
    assert.equal([...front].length <= 2 * 220 + GAP.length + 6, true);
  });
  test('Chinese: sentences end at 。, and a line’s end makes no space', () => {
    const cjk = '二叉搜索树是一种有根的二叉树。每个结点的键都大于其左子树\n中的所有键，并且小于其右子树中的键。查找的时间与树的高度成正比。\n';
    assert.deepEqual(blank(cjk, '左子树'), { front: '每个结点的键都大于其[…]中的所有键，并且小于其右子树中的键。', back: '左子树' });
  });
  test('places that are off the page are held to it', () => {
    assert.deepEqual(clozeOf('abc def.', 50, 60), { front: GAP, back: '' });
    assert.deepEqual(clozeOf('', 0, 0), { front: GAP, back: '' });
    assert.deepEqual(clozeOf('abc def ghi jkl.', 4, 7), { front: 'abc […] ghi jkl.', back: 'def' });
    assert.deepEqual(clozeOf('abc def ghi jkl.', 7, 4), { front: GAP, back: '' }); // (b before a: nothing is picked)
  });
  test('the words come out as copying gives them (text.js: plain)', async (t) => {
    const text = await import('../../js/text.js').catch(() => null);
    if (!text) return t.skip('js/text.js does not load under this node');
    for (const s of ['bal-\nanced tree', 'soft\u00ad\nhyphen', 'two\nlines  here', '左子树\n中的', 'a \n b', 'well-\nKnown', '\u2f08\u2f2f']) assert.equal(clozeOf(`x ${s} y`, 2, 2 + s.length).back, text.plain(s), JSON.stringify(s));
  });
});

// ------------------------------------------------------------------ the picture of a snip
describe('where a box falls in the picture of its page', () => {
  test('the whole of a page of the book’s own shape', () => {
    assert.deepEqual(snipFrame(700, 1000, 0.7, [0, 0, 1, 1]), { W: 1120, H: 1600, scale: 1.6, ox: 0, oy: 0, x: 0, y: 0, w: 1120, h: 1600 });
  });
  test('a part: its longer side comes to `side`', () => {
    const f = snipFrame(700, 1000, 0.7, [0.1, 0.2, 0.9, 0.5]);
    assert.equal(Math.max(f.w, f.h), 1600);
    assert.deepEqual([f.W, f.H, f.x, f.y, f.w, f.h], [2000, 2857, 200, 571, 1600, 858]);
  });
  test('a small part: the whole page would be no larger than 4096 px', () => {
    assert.deepEqual(snipFrame(700, 1000, 0.7, [0.25, 0.4, 0.75, 0.5]), { W: 2867, H: 4096, scale: 4.095714285714286, ox: 0, oy: 0, x: 717, y: 1638, w: 1433, h: 410 });
    const word = snipFrame(700, 1000, 0.7, [0.4, 0.5, 0.5, 0.52]);
    assert.deepEqual([word.W, word.H, word.w, word.h], [2867, 4096, 287, 82]);
    const wide = snipFrame(1400, 1000, 1.4, [0.1, 0.1, 0.2, 0.2]);
    assert.deepEqual([wide.W, wide.H], [4096, 2926]); // (a book wider than high: its width is the longer side)
  });
  test('a page of another shape lies in the middle of the box; the strips beside it are no part of the picture', () => {
    // a page lying on its side in an upright book: it fills the width, and stands 578 px below the head
    assert.deepEqual(snipFrame(842, 595, 0.7, [0, 0, 1, 1]), { W: 1600, H: 2286, scale: 1.9002375296912113, ox: 0, oy: 578, x: 0, y: 578, w: 1600, h: 1131 });
    assert.equal(snipFrame(842, 595, 0.7, [0.1, 0.02, 0.9, 0.2]), null); // (all of it in the strip above the page)
    const part = snipFrame(842, 595, 0.7, [0.1, 0.2, 0.9, 0.4]);
    assert.deepEqual([part.y, part.oy, part.h], [722, 722, 421]); // (begins where the page does)
  });
  test('a box drawn from right to left, or upwards, is the same box', () => {
    assert.deepEqual(snipFrame(700, 1000, 0.7, [0.75, 0.5, 0.25, 0.4]), snipFrame(700, 1000, 0.7, [0.25, 0.4, 0.75, 0.5]));
  });
  test('side is held between 64 and 4096', () => {
    assert.deepEqual(snipFrame(700, 1000, 0.7, [0, 0, 1, 1], 9999), snipFrame(700, 1000, 0.7, [0, 0, 1, 1], 4096));
    assert.equal(snipFrame(700, 1000, 0.7, [0, 0, 1, 1], 4096).H, 4096);
    assert.equal(snipFrame(700, 1000, 0.7, [0, 0, 1, 1], 1).H, 64);
  });
  test('nothing to take: no frame', () => {
    assert.equal(snipFrame(700, 1000, 0.7, [0.5, 0.5, 0.5, 0.9]), null);
    assert.equal(snipFrame(0, 1000, 0.7, [0, 0, 1, 1]), null);
    assert.equal(snipFrame(700, 1000, 0, [0, 0, 1, 1]), null);
  });
  test('the part is cut from the very picture renderPageToCanvas would make', () => {
    // pdfdoc.js:184-207, with boxW = W and boxH = H: the page is scaled by min(W / pw, H / ph) and begins at (ox, oy)
    for (const [pw, ph, aspect] of [[595, 842, 0.7], [842, 595, 0.7], [612, 792, 0.7059], [500, 800, 0.74], [1000, 700, 1.3]]) {
      const f = snipFrame(pw, ph, aspect, [0.2, 0.3, 0.6, 0.7]);
      const scale = Math.min(f.W / pw, f.H / ph);
      assert.equal(f.scale, scale);
      assert.equal(f.ox, Math.round((f.W - pw * scale) / 2));
      assert.equal(f.oy, Math.round((f.H - ph * scale) / 2));
      assert.equal(f.W, Math.round(f.H * aspect));
      assert.equal(f.x >= f.ox && f.x + f.w <= f.ox + Math.round(pw * scale), true);
      assert.equal(f.y >= f.oy && f.y + f.h <= f.oy + Math.round(ph * scale), true);
    }
  });
  test('a letter stands in the picture where text.js says it stands on the page', () => {
    // text.js:114-128: a spot X, Y of the PDF page (scale 1) is u = ox + X * sx, v = oy + Y * sy in the page box
    for (const [pw, ph, aspect] of [[595, 842, 0.7], [842, 595, 0.7], [500, 800, 0.74], [1000, 700, 1.3]]) {
      const own = pw / ph;
      let [sx, sy, ox, oy] = [1 / pw, 1 / ph, 0, 0];
      if (own > aspect) {
        sy *= aspect / own;
        oy = (1 - aspect / own) / 2;
      } else {
        sx *= own / aspect;
        ox = (1 - own / aspect) / 2;
      }
      const f = snipFrame(pw, ph, aspect, [0, 0, 1, 1]);
      for (const [X, Y] of [[0, 0], [pw / 3, ph / 2], [pw, ph]]) {
        assert.equal(Math.abs((ox + X * sx) * f.W - (f.ox + X * f.scale)) <= 1, true, `x of ${X} on ${pw} × ${ph}`);
        assert.equal(Math.abs((oy + Y * sy) * f.H - (f.oy + Y * f.scale)) <= 1, true, `y of ${Y} on ${pw} × ${ph}`);
      }
    }
  });
});
