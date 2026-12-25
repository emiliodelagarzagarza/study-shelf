// What js/study/handoff.js promises: books and questions by shelf, the texts that are copied, the names of files, the
// mark of a question, and pages lifted out of a PDF (with the pdf-lib that is in vendor/).
//
//   node --test "tests/study/*.test.mjs"
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { askMark, byShelf, cutPages, fileWords, hollow, isQuestion, pageWords, pagesName, pagesWords, questionsOf, questionsText, recallText, unlink } from '../../js/study/handoff.js';

const lib = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
const { PDFDocument, PDFName, PDFArray, PDFString, ReadingDirection } = lib;

describe('byShelf', () => {
  const shelves = [{ id: 's2', name: 'Calculus' }, { id: 's1', name: 'Algorithms' }];
  const metas = [
    { id: 'a', title: 'Zeta', shelf: 's1' },
    { id: 'b', title: 'alpha 10', shelf: 's1' },
    { id: 'c', title: 'Alpha 9', shelf: 's1' },
    { id: 'd', title: 'Loose' },
    { id: 'e', title: 'Orphan', shelf: 'gone' },
    { id: 'f', title: 'Stewart', shelf: 's2' },
  ];
  test('shelves in their own order, then the books on none; each by title, numbers counted', () => {
    const g = byShelf(metas, shelves);
    assert.deepEqual(g.map((x) => [x.id, x.name, x.books.map((m) => m.id)]), [['s2', 'Calculus', ['f']], ['s1', 'Algorithms', ['c', 'b', 'a']], [null, '', ['d', 'e']]]);
  });
  test('a book whose shelf is gone stands with those on none', () => {
    assert.equal(byShelf(metas, shelves).at(-1).books.some((m) => m.id === 'e'), true);
  });
  test('only what is kept; a shelf left with nothing is left out', () => {
    const g = byShelf(metas, shelves, (m) => m.id === 'a' || m.id === 'd');
    assert.deepEqual(g.map((x) => [x.id, x.books.map((m) => m.id)]), [['s1', ['a']], [null, ['d']]]);
  });
  test('no shelves: one group without a name; no books: no groups', () => {
    assert.deepEqual(byShelf(metas, []).map((x) => [x.id, x.books.length]), [[null, 6]]);
    assert.deepEqual(byShelf([], shelves), []);
  });
  test('nothing that is handed in is changed', () => {
    const before = metas.map((m) => m.id).join();
    byShelf(metas, shelves);
    assert.equal(metas.map((m) => m.id).join(), before);
  });
});

describe('questions', () => {
  test('isQuestion: flagged, with words, and not answered (unless all)', () => {
    assert.equal(isQuestion({ ask: true, t: 'Why?' }), true);
    assert.equal(isQuestion({ ask: true, t: '' }), false);
    assert.equal(isQuestion({ ask: true }), false);
    assert.equal(isQuestion({ t: 'Why?' }), false);
    assert.equal(isQuestion({ ask: true, t: 'Why?', answered: 20811 }), false);
    assert.equal(isQuestion({ ask: true, t: 'Why?', answered: 20811 }, true), true);
    assert.equal(isQuestion(null), false);
  });
  const notes = [
    { id: 'n1', page: 9, v: 0.5, t: 'plain' },
    { id: 'n2', page: 9, v: 0.7, t: 'second on 9', ask: true },
    { id: 'n3', page: 3, v: 0.2, t: 'on 3', ask: true },
    { id: 'n4', page: 9, v: 0.1, t: 'first on 9', ask: true },
    { id: 'n5', page: 5, v: 0.1, t: 'answered', ask: true, answered: 20800 },
  ];
  test('questionsOf: by page, then down the page; the answered only when asked for', () => {
    assert.deepEqual(questionsOf({ notes }).map((n) => n.id), ['n3', 'n4', 'n2']);
    assert.deepEqual(questionsOf({ notes }, true).map((n) => n.id), ['n3', 'n5', 'n4', 'n2']);
  });
  test('questionsOf: a book read from right to left begins at its last page', () => {
    assert.deepEqual(questionsOf({ notes, rtl: true }).map((n) => n.id), ['n4', 'n2', 'n3']);
  });
  test('questionsOf: a book without notes', () => {
    assert.deepEqual(questionsOf({}), []);
  });
});

describe('the texts', () => {
  test('pageWords and pagesWords', () => {
    assert.equal(pageWords('112', 130), 'p. 112');
    assert.equal(pageWords('xii', 12), 'p. xii');
    assert.equal(pageWords('(5)', 5), 'page 5 of the file');
    assert.equal(pagesWords('51', 69, '80', 98), 'pp. 51–80');
    assert.equal(pagesWords('51', 69, '51', 69), 'p. 51');
    assert.equal(pagesWords('(5)', 5, '9', 9), 'pages 5–9 of the file');
    assert.equal(pagesWords('(9)', 9, '(5)', 5), 'pages 5–9 of the file');
    assert.equal(pagesWords('1', 30, '30', 1), 'pp. 1–30');
  });
  test('questionsText: a first line, each book over its questions, one to a line', () => {
    const text = questionsText('Linear algebra', [
      { title: 'Linear Algebra Done Right', author: 'Sheldon Axler', questions: [{ t: 'Why is the null space\n a subspace?', q: 'the null space of T is a subspace of V', at: 'p. 62' }, { t: 'Does this need finite dimension?', at: 'p. 71' }] },
      { title: 'No questions here', author: '', questions: [] },
      { title: 'Problem set 4', author: '', questions: [{ t: 'Is 3(b) a typo?', at: 'page 2 of the file' }] },
    ]);
    assert.equal(
      text,
      'Open questions: Linear algebra\n\nSheldon Axler, Linear Algebra Done Right\n- Why is the null space a subspace? (p. 62, on “the null space of T is a subspace of V”)\n- Does this need finite dimension? (p. 71)\n\nProblem set 4\n- Is 3(b) a typo? (page 2 of the file)',
    );
  });
  test('questionsText: no shelf, and long quoted words are cut', () => {
    const text = questionsText('', [{ title: 'T', questions: [{ t: 'Q', q: 'x'.repeat(200), at: 'p. 1' }] }]);
    assert.equal(text.split('\n')[0], 'Open questions');
    const quoted = text.split('“')[1].split('”')[0];
    assert.equal(quoted.length, 160);
    assert.equal(quoted.endsWith('…'), true);
  });
  test('recallText: one line that says what it is, an empty line, the text', () => {
    assert.equal(
      recallText({ title: 'Linear Algebra Done Right', author: 'Sheldon Axler', part: '3 Linear maps', pages: 'pp. 51–80', text: '  A linear map keeps sums.\nIts null space is a subspace.\n' }),
      'What I recall of “3 Linear maps” (Sheldon Axler, Linear Algebra Done Right, pp. 51–80), written from memory with the book shut:\n\nA linear map keeps sums.\nIts null space is a subspace.',
    );
  });
});

describe('the names of files', () => {
  test('fileWords', () => {
    assert.equal(fileWords('Calculus: Early  Transcendentals / 8e?'), 'Calculus Early Transcendentals 8e');
    assert.equal(fileWords(' ..hidden. '), 'hidden');
    assert.equal(fileWords('a\u0000b\tc'), 'a b c');
    assert.equal(fileWords('x'.repeat(100)).length, 60);
    assert.equal(fileWords('word '.repeat(20), 10), 'word word');
    assert.equal(fileWords(null), '');
  });
  test('pagesName', () => {
    assert.equal(pagesName({ title: 'Linear Algebra Done Right' }, '3 Linear maps', '51–80'), 'Linear Algebra Done Right, 3 Linear maps (51–80).pdf');
    assert.equal(pagesName({ title: '', fileName: 'ps4.PDF' }, '', '(2)'), 'ps4 (2).pdf');
    assert.equal(pagesName({}, 'Part', ''), 'Book, Part.pdf');
    assert.equal(pagesName({ title: 'Notes' }, 'Notes', '1–3'), 'Notes (1–3).pdf');
    assert.equal(pagesName({ title: 'A/B: C' }, 'x'.repeat(90), '1'), `A B C, ${'x'.repeat(60)} (1).pdf`);
  });
});

describe('the mark of a question', () => {
  /** A canvas that only remembers how far what is drawn on it reaches. */
  const fake = () => {
    const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, calls: [] };
    const reach = (x, y, r = 0) => {
      box.x0 = Math.min(box.x0, x - r);
      box.x1 = Math.max(box.x1, x + r);
      box.y0 = Math.min(box.y0, y - r);
      box.y1 = Math.max(box.y1, y + r);
    };
    const ctx = {
      lineWidth: 1,
      beginPath: () => box.calls.push('begin'),
      arc: (x, y, r) => (box.calls.push('arc'), reach(x, y, r + ctx.lineWidth / 2)),
      bezierCurveTo: (a, b, c, d, x, y) => (box.calls.push('curve'), reach(a, b, ctx.lineWidth / 2), reach(c, d, ctx.lineWidth / 2), reach(x, y, ctx.lineWidth / 2)),
      stroke: () => box.calls.push('stroke'),
      fill: () => box.calls.push('fill'),
    };
    return { ctx, box };
  };
  for (const s of [20, 109, 174]) {
    test(`on a slip of ${s} px it stays a sixth of the slip clear of every edge, and clear of the turned-up corner`, () => {
      const { ctx, box } = fake();
      askMark(ctx, s, 'rgba(71,62,24,0.96)');
      assert.equal(ctx.strokeStyle, 'rgba(71,62,24,0.96)');
      assert.equal(ctx.fillStyle, 'rgba(71,62,24,0.96)');
      assert.deepEqual(box.calls, ['begin', 'arc', 'curve', 'stroke', 'begin', 'arc', 'fill']);
      for (const v of [box.x0, box.x1, box.y0, box.y1]) assert.ok(Math.abs(v) <= s / 2 - s / 6, `${v} of ${s}`);
      assert.ok(box.x1 < 0.2 * s, 'left of the corner (which begins at 0.2 s)');
      assert.ok(box.y1 - box.y0 > 0.5 * s, 'more than half the slip tall: it can be seen');
    });
  }
});

describe('pages as a PDF', () => {
  /** A book of n pages, page i (from 1) 300 + i points wide. Page 3 leads to page 20 (a destination), page 4 to page 25
   *  (an action), page 5 out to the web and to a named place. */
  async function book(n = 30) {
    const pdf = await PDFDocument.create();
    const pages = [];
    for (let i = 1; i <= n; i++) {
      const p = pdf.addPage([300 + i, 500]);
      p.drawRectangle({ x: 10, y: 10, width: 50, height: 50 });
      pages.push(p);
    }
    const annot = (dict) => pdf.context.register(pdf.context.obj(dict));
    const set = (i, list) => pages[i - 1].node.set(PDFName.of('Annots'), pdf.context.obj(list));
    set(3, [annot({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [pages[19].ref, 'Fit'] })]);
    set(4, [annot({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], A: { Type: 'Action', S: 'GoTo', D: [pages[24].ref, 'Fit'] } })]);
    set(5, [annot({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.org/') } }), annot({ Type: 'Annot', Subtype: 'Link', Rect: [0, 9, 9, 18], Dest: PDFName.of('chapter.2') }), annot({ Type: 'Annot', Subtype: 'Text', Rect: [0, 20, 9, 29], Contents: PDFString.of('a note') })]);
    return pdf.save();
  }
  const widths = async (bytes) => (await PDFDocument.load(bytes)).getPages().map((p) => Math.round(p.getWidth()) - 300);
  const open = async () => PDFDocument.load(await book(), { updateMetadata: false });

  test('pages 3 to 5, in their order', async () => {
    assert.deepEqual(await widths(await cutPages(lib, await open(), 3, 5)), [3, 4, 5]);
  });
  test('either end may be the larger; one page alone', async () => {
    assert.deepEqual(await widths(await cutPages(lib, await open(), 5, 3)), [3, 4, 5]);
    assert.deepEqual(await widths(await cutPages(lib, await open(), 7, 7)), [7]);
  });
  test('ends beyond the book are held within it; a run wholly outside is refused', async () => {
    assert.deepEqual(await widths(await cutPages(lib, await open(), 28, 99)), [28, 29, 30]);
    assert.deepEqual(await widths(await cutPages(lib, await open(), -4, 2)), [1, 2]);
    await assert.rejects(cutPages(lib, await open(), 31, 40), /not in the book/);
  });
  test('read from right to left: the last page first, and the file says so', async () => {
    const out = await PDFDocument.load(await cutPages(lib, await open(), 3, 5, { rtl: true }));
    assert.deepEqual(out.getPages().map((p) => Math.round(p.getWidth()) - 300), [5, 4, 3]);
    assert.equal(out.catalog.getOrCreateViewerPreferences().getReadingDirection(), ReadingDirection.R2L);
  });
  test('the title is written into the file', async () => {
    const out = await PDFDocument.load(await cutPages(lib, await open(), 1, 2, { title: 'Book, Part' }), { updateMetadata: false });
    assert.equal(out.getTitle(), 'Book, Part');
  });
  test('links into the book are taken off, and bring no other page along', async () => {
    const plain = await PDFDocument.create();
    for (const p of await plain.copyPages(await open(), [2, 3, 4])) plain.addPage(p);
    const dragged = plain.context.enumerateIndirectObjects().length;
    const src = await open();
    const bytes = await cutPages(lib, src, 3, 5);
    const out = await PDFDocument.load(bytes, { updateMetadata: false });
    // (three pages, each with its content: no fourth page's content came along)
    assert.ok(out.context.enumerateIndirectObjects().length < dragged, 'fewer objects than a copy with the links left on');
    const annots = (i) => out.getPage(i).node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    assert.equal(annots(0) ? annots(0).size() : 0, 0);
    assert.equal(annots(1) ? annots(1).size() : 0, 0);
    assert.equal(annots(2).size(), 2, 'the link to the web and the note stay');
  });
  test('unlink: counts what it took, leaves pages without links alone', async () => {
    const src = await open();
    assert.equal(unlink(lib, src.getPage(0)), 0);
    assert.equal(unlink(lib, src.getPage(2)), 1);
    assert.equal(unlink(lib, src.getPage(4)), 1);
    assert.equal(unlink(lib, src.getPage(4)), 0);
  });
  test('hollow: every page but those kept loses what is on it, and keeps its size', async () => {
    const src = await open();
    hollow(lib, src, new Set([2]));
    const has = (i, key) => src.getPage(i).node.has(PDFName.of(key));
    assert.equal(has(2, 'Contents'), true);
    assert.equal(has(2, 'Annots'), true);
    assert.equal(has(0, 'Contents'), false);
    assert.equal(has(19, 'Contents'), false);
    assert.equal(has(4, 'Annots'), false);
    assert.equal(has(0, 'MediaBox'), true);
    assert.equal(src.getPageCount(), 30);
  });
  test('a field that shows on other pages and the thread of an article bring none of their print along', async () => {
    // twelve pages, each with 20 000 bytes that are its own; one field shows on pages 3, 8 and 11; a thread runs from
    // page 4 to page 10
    const pdf = await PDFDocument.create();
    const pages = [];
    for (let i = 0; i < 12; i++) {
      const p = pdf.addPage([300, 500]);
      p.node.set(PDFName.of('PieceInfo'), pdf.context.register(pdf.context.stream(new Uint8Array(20000).fill(65 + i))));
      pages.push(p);
    }
    const field = pdf.getForm().createTextField('name');
    for (const i of [2, 7, 10]) field.addToPage(pages[i], { x: 20, y: 20, width: 100, height: 20 });
    const ctx = pdf.context;
    const thread = ctx.register(ctx.obj({ Type: 'Thread' }));
    const b1 = ctx.obj({ Type: 'Bead', T: thread, P: pages[3].ref });
    const b2 = ctx.obj({ Type: 'Bead', T: thread, P: pages[9].ref });
    const r1 = ctx.register(b1);
    const r2 = ctx.register(b2);
    b1.set(PDFName.of('N'), r2);
    b2.set(PDFName.of('N'), r1);
    pages[3].node.set(PDFName.of('B'), ctx.obj([r1]));
    pages[9].node.set(PDFName.of('B'), ctx.obj([r2]));
    const bytes = await pdf.save();
    const load = () => PDFDocument.load(bytes, { updateMetadata: false });
    // (as it would be without: a plain copy of page 3 brings pages 8 and 11 with it)
    const plain = await PDFDocument.create();
    for (const p of await plain.copyPages(await load(), [2])) plain.addPage(p);
    assert.ok((await plain.save()).length > 60000, 'the fixture does drag pages along');
    const field3 = await cutPages(lib, await load(), 3, 3);
    assert.ok(field3.length > 20000 && field3.length < 30000, `page 3 alone: ${field3.length} bytes`);
    const thread4 = await cutPages(lib, await load(), 4, 4);
    assert.ok(thread4.length > 20000 && thread4.length < 30000, `page 4 alone: ${thread4.length} bytes`);
    assert.equal((await PDFDocument.load(field3)).getPageCount(), 1);
  });
});
