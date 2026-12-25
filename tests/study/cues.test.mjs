// What a part held (js/study/cues.js): the pure helpers. Run: node --test tests/study/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAPS, clip, entryOf, headsUnder, joinLines, litGroups, marksIn, notesIn, pagesOf, recallCues } from '../../js/study/cues.js';

// A stroke as words.js alongLine leaves it (:26-44): along a line from x0 to x1 at height y, carrying its words. In these
// tests lines stand 0.024 of the page apart and a stroke is nearly as high as that: w * aspect = 0.022.
const lit = (t, x0, x1, y, more = {}) => ({ tool: 'yellow', pts: [x0, y, (x0 + x1) / 2, y, x1, y], w: 0.0314, c: [255, 240, 130], a: 0.8, tip: 'chisel', wf: [1, 1, 1], t, ...more });
const OUTLINE = [
  { title: 'Preface', page: 5, depth: 0 },
  { title: '1 Sorting', page: 11, depth: 0 },
  { title: '1.1 Insertion sort', page: 11, depth: 1 },
  { title: 'Loop invariants', page: 13, depth: 2 },
  { title: 'Exercises', page: 18, depth: 2 },
  { title: '1.2 Merge sort', page: 19, depth: 1 },
  { title: 'Exercises', page: 27, depth: 2 },
  { title: '2 Heaps', page: 29, depth: 0 },
  { title: '2.1 The heap property', page: null, depth: 1 },
  { title: 'Exercises', page: 40, depth: 1 },
];
const row = (title, from, to, more = {}) => ({ i: 0, k: 'o:00000000.0', title, depth: 0, from, to, end: to, own: false, up: -1, kids: [], ...more });

test('joinLines: a space between lines, a broken word whole again', () => {
  assert.equal(joinLines(['the loop in-', 'variant holds', 'before each pass']), 'the loop invariant holds before each pass');
  assert.equal(joinLines(['well-', 'Known results']), 'well- Known results'); // (a capital after the break: the hyphen is the text's own)
  assert.equal(joinLines(['one  ', '  two']), 'one two');
  assert.equal(joinLines([]), '');
});

test('joinLines: no space beside Chinese or Japanese', () => {
  assert.equal(joinLines(['学而时习之', '不亦说乎']), '学而时习之不亦说乎');
  assert.equal(joinLines(['see 道', 'and on']), 'see 道and on');
});

test('clip: short texts whole, long ones cut at a space with an ellipsis', () => {
  assert.equal(clip('  short  ', 20), 'short');
  assert.equal(clip('one two three four five', 14), 'one two three…');
  assert.equal(clip('abcdefghijklmnopqrstuvwxyz', 10), 'abcdefghij…'); // (no space near: cut where it is)
  assert.equal(clip(null), '');
});

test('pagesOf: from the first page to the shared last one', () => {
  assert.deepEqual(pagesOf({ from: 11, to: 18, end: 19 }), [11, 19]);
  assert.deepEqual(pagesOf({ from: 11, to: 18 }), [11, 18]);
  assert.deepEqual(pagesOf({ from: 30, to: 12, end: 12 }), [12, 30]); // (a book read from right to left)
  assert.deepEqual(pagesOf({}), [1, 0]); // (no pages: nothing lies in it)
});

test('entryOf: by title, and of several with one title the nearest page', () => {
  assert.equal(entryOf(OUTLINE, row('1 Sorting', 11, 28)), 1);
  assert.equal(entryOf(OUTLINE, row('Exercises', 27, 28)), 6);
  assert.equal(entryOf(OUTLINE, row('Exercises', 18, 18)), 4);
  assert.equal(entryOf(OUTLINE, row('Exercises', 41, 44)), 9);
  assert.equal(entryOf(OUTLINE, row('  1   Sorting ', 11, 28)), 1); // (spaces do not count)
  assert.equal(entryOf(OUTLINE, row('Not in the book', 11, 28)), -1);
  assert.equal(entryOf(OUTLINE, row('1 Sorting', 11, 28, { own: true })), -1);
  assert.equal(entryOf(null, row('1 Sorting', 11, 28)), -1);
  // as near on either side: the earlier one
  assert.equal(entryOf([{ title: 'Notes', page: 10, depth: 0 }, { title: 'Notes', page: 20, depth: 0 }], row('Notes', 15, 16)), 0);
  // an entry without a page is the last choice, but a choice
  assert.equal(entryOf([{ title: 'Notes', page: null, depth: 0 }], row('Notes', 15, 16)), 0);
});

test('headsUnder: every depth under the part, until the next of its rank', () => {
  assert.deepEqual(headsUnder(OUTLINE, row('1 Sorting', 11, 28)), {
    heads: [
      { title: '1.1 Insertion sort', depth: 0 },
      { title: 'Loop invariants', depth: 1 },
      { title: 'Exercises', depth: 1 },
      { title: '1.2 Merge sort', depth: 0 },
      { title: 'Exercises', depth: 1 },
    ],
    cut: 0,
  });
  assert.deepEqual(headsUnder(OUTLINE, row('1.2 Merge sort', 19, 28)).heads, [{ title: 'Exercises', depth: 0 }]);
  assert.deepEqual(headsUnder(OUTLINE, row('Preface', 5, 10)), { heads: [], cut: 0 });
  // (an entry without a page is a heading all the same)
  assert.deepEqual(headsUnder(OUTLINE, row('2 Heaps', 29, 44)).heads, [{ title: '2.1 The heap property', depth: 0 }, { title: 'Exercises', depth: 0 }]);
});

test('headsUnder: a part added by hand takes the entries that begin in its pages', () => {
  assert.deepEqual(headsUnder(OUTLINE, row('Week 2', 13, 19, { own: true, k: 'own:x1' })).heads, [
    { title: 'Loop invariants', depth: 1 },
    { title: 'Exercises', depth: 1 },
    { title: '1.2 Merge sort', depth: 0 },
  ]);
  // the page its end shares with the next part is not its own: what begins there is the next part's heading
  assert.deepEqual(headsUnder(OUTLINE, row('Week 2', 13, 18, { own: true, end: 19 })).heads.map((h) => h.title), ['Loop invariants', 'Exercises']);
  assert.deepEqual(headsUnder([], row('Week 2', 13, 19, { own: true })), { heads: [], cut: 0 });
  assert.deepEqual(headsUnder(undefined, row('Week 2', 13, 19, { own: true })), { heads: [], cut: 0 });
});

test('headsUnder: capped, and it says how many were left out', () => {
  const many = [{ title: 'Long chapter', page: 1, depth: 0 }, ...Array.from({ length: 70 }, (_, i) => ({ title: `Section ${i + 1}`, page: 2 + i, depth: 1 }))];
  const got = headsUnder(many, row('Long chapter', 1, 80));
  assert.equal(got.heads.length, CAPS.heads);
  assert.equal(got.cut, 70 - CAPS.heads);
  assert.equal(got.heads[0].title, 'Section 1');
});

test('headsUnder: depth never above 3', () => {
  const deep = [{ title: 'A', page: 1, depth: 0 }, { title: 'B', page: 1, depth: 1 }, { title: 'C', page: 1, depth: 2 }, { title: 'D', page: 1, depth: 3 }];
  assert.deepEqual(headsUnder(deep, row('A', 1, 9)).heads.map((h) => h.depth), [0, 1, 2]);
});

test('litGroups: lines of one highlight are one text, top to bottom', () => {
  const page = [lit('variant holds before', 0.1, 0.5, 0.224), lit('A loop in-', 0.6, 0.9, 0.2), lit('Second mark', 0.1, 0.4, 0.6)];
  assert.deepEqual(litGroups(page, 0.7).map((g) => g.text), ['A loop invariant holds before', 'Second mark']);
});

test('litGroups: another colour is another highlight; strokes without words, the pen and the pencil are left out', () => {
  const page = [
    lit('yellow words', 0.1, 0.9, 0.2),
    lit('pink words', 0.1, 0.9, 0.224, { tool: 'pink', c: [255, 150, 200] }),
    { tool: 'yellow', pts: [0.1, 0.4, 0.5, 0.41], w: 0.0314 }, // drawn freehand: no words
    lit('written', 0.1, 0.9, 0.5, { tool: 'pen' }),
    lit('   ', 0.1, 0.9, 0.7),
  ];
  assert.deepEqual(litGroups(page, 0.7).map((g) => g.text), ['yellow words', 'pink words']);
  assert.deepEqual(litGroups(null), []);
});

test('litGroups: a line that begins in the right half after one that ended on the left is a new highlight', () => {
  const page = [lit('ends on the left', 0.1, 0.4, 0.2), lit('begins on the right', 0.5, 0.9, 0.224)];
  assert.equal(litGroups(page, 0.7).length, 2);
});

test('litGroups: down a column of Chinese, and on in the next column to the left', () => {
  const down = (t, x, y0, y1) => ({ tool: 'yellow', pts: [x, y0, x, (y0 + y1) / 2, x, y1], w: 0.03, c: [255, 240, 130], a: 0.8, tip: 'across', wf: [1, 1, 1], t });
  const page = [down('不亦说乎', 0.76, 0.1, 0.4), down('学而时习之', 0.8, 0.1, 0.5)];
  assert.deepEqual(litGroups(page, 0.7).map((g) => g.text), ['学而时习之不亦说乎']);
});

test('litGroups: a stroke saved without a colour counts as yellow', () => {
  const page = [lit('first line', 0.6, 0.9, 0.2, { c: undefined }), lit('second line', 0.1, 0.5, 0.224)];
  assert.deepEqual(litGroups(page, 0.7).map((g) => g.text), ['first line second line']);
});

test('marksIn: only the pages asked for, in reading order, capped', () => {
  const marks = new Map([
    [30, [lit('on thirty', 0.1, 0.9, 0.2)]],
    [12, [lit('on twelve', 0.1, 0.9, 0.5), lit('top of twelve', 0.1, 0.9, 0.1)]],
    [11, [lit('on eleven', 0.1, 0.9, 0.2)]],
    [10, [lit('before the part', 0.1, 0.9, 0.2)]],
  ]);
  assert.deepEqual(marksIn(marks, 11, 28), { marks: [{ page: 11, text: 'on eleven' }, { page: 12, text: 'top of twelve' }, { page: 12, text: 'on twelve' }], cut: 0 });
  assert.deepEqual(marksIn(marks, 11, 30, { rtl: true }).marks.map((m) => m.page), [30, 12, 12, 11]);
  assert.deepEqual(marksIn(marks, 10, 30, { cap: 2 }), { marks: [{ page: 10, text: 'before the part' }, { page: 11, text: 'on eleven' }], cut: 3 });
  assert.deepEqual(marksIn(null, 1, 9), { marks: [], cut: 0 });
  assert.equal(marksIn(new Map([[5, [lit('x'.repeat(50) + ' ' + 'y'.repeat(400), 0.1, 0.9, 0.2)]]]), 1, 9).marks[0].text.length <= CAPS.text + 1, true);
});

test('notesIn: notes with words in the pages, by page and then down the page', () => {
  const notes = [
    { id: 'n3', page: 14, u: 0.5, v: 0.8, c: 'yellow', t: 'lower', at: 3 },
    { id: 'n1', page: 14, u: 0.5, v: 0.2, c: 'yellow', t: ' upper ', q: 'the  quoted\nwords', at: 2 },
    { id: 'n2', page: 12, u: 0.5, v: 0.5, c: 'yellow', t: 'earlier', at: 9 },
    { id: 'n4', page: 15, u: 0.5, v: 0.5, c: 'yellow', t: '   ', at: 1 },
    { id: 'n5', page: 40, u: 0.5, v: 0.5, c: 'yellow', t: 'outside', at: 1 },
  ];
  assert.deepEqual(notesIn(notes, 11, 28), {
    notes: [
      { page: 12, text: 'earlier', quote: '' },
      { page: 14, text: 'upper', quote: 'the quoted words' },
      { page: 14, text: 'lower', quote: '' },
    ],
    cut: 0,
  });
  assert.deepEqual(notesIn(notes, 11, 28, { cap: 1 }).cut, 2);
  assert.deepEqual(notesIn(undefined, 1, 9), { notes: [], cut: 0 });
});

test('recallCues: headings and notes come even when the store cannot be read', async () => {
  // (node has no IndexedDB: getMarks fails, and that must not take the rest away)
  const meta = { id: 'b1', aspect: 0.7, outline: OUTLINE, notes: [{ id: 'n1', page: 12, u: 0.5, v: 0.5, c: 'yellow', t: 'a note', at: 1 }] };
  const got = await recallCues(meta, row('1 Sorting', 11, 28));
  assert.equal(got.heads.length, 5);
  assert.deepEqual(got.marks, []);
  assert.deepEqual(got.notes, [{ page: 12, text: 'a note', quote: '' }]);
  assert.deepEqual(got.cut, { heads: 0, marks: 0, notes: 0 });
});

test('joinLines agrees with text.js plain on what strokes carry', async (t) => {
  let plain;
  try {
    ({ plain } = await import('../../js/text.js'));
  } catch {
    return t.skip('js/text.js does not load here (it brings pdf.js)');
  }
  for (const lines of [['the loop in-', 'variant holds'], ['学而时习之', '不亦说乎'], ['a b', 'c d', 'e'], ['co\u00ad', 'operate'], ['one', 'Two-', 'three']]) assert.equal(joinLines(lines), plain(lines.join('\n')), JSON.stringify(lines));
});
