// What the study side needs that touches no part of the interface: how books and questions are listed by shelf, the
// texts that are copied out for the tutor, the mark a question wears on its slip, and a part's pages as a PDF of their
// own. Plain functions over plain data. Only pagesPdf reads the stored book, and it fetches what it needs for that (the
// store, pdf-lib, pdfcrypt.js) when it is first asked: so this file loads anywhere, a test included. The interface side
// is js/ui-study.js.

// ------------------------------------------------------------------ by shelf
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const byTitle = (a, b) => collator.compare(a.title || '', b.title || '');

/** Books by shelf, as the bookcase has them: your shelves in their order, then the books on none (id null, no name).
 *  Each shelf's books by title; a shelf with none of them is left out. `keep`: which books count (default: all). */
export function byShelf(metas, shelves, keep = () => true) {
  const groups = shelves.map((s) => ({ id: s.id, name: s.name, books: metas.filter((m) => m.shelf === s.id && keep(m)).sort(byTitle) }));
  // (a book whose shelf is gone stands with those on none, as it does in the bookcase: arrange.js, layout)
  groups.push({ id: null, name: '', books: metas.filter((m) => (!m.shelf || !shelves.some((s) => s.id === m.shelf)) && keep(m)).sort(byTitle) });
  return groups.filter((g) => g.books.length);
}

// ------------------------------------------------------------------ questions
/** Is this sticky note a question that is still open? With `all`: or one that was answered. (One without words is no
 *  note yet: the app drops it.) Without `all` this is the very test Study counts questions by (db.js: openAsk). */
export const isQuestion = (n, all = false) => !!(n && n.ask && n.t && (all || !n.answered));

/** A book's questions in the order of its pages (read from right to left: from its last page down), then down the page. */
export function questionsOf(meta, all = false) {
  return (meta.notes || []).filter((n) => isQuestion(n, all)).sort((a, b) => (meta.rtl ? b.page - a.page : a.page - b.page) || a.v - b.v);
}

// ------------------------------------------------------------------ the texts
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const bare = (name) => /^\(.*\)$/.test(String(name)); // (a page without a printed number is named by its place in the file, in brackets: text.js, Numbers)

/** Where a page is, for a text: "p. 112"; one without a printed number: "page 5 of the file". */
export const pageWords = (name, n) => (bare(name) ? `page ${n} of the file` : `p. ${name}`);

/** … and a run of pages, first the one read first: "pp. 51–80", "p. 51", "pages 5–9 of the file". */
export function pagesWords(nameA, a, nameB, b) {
  if (a === b) return pageWords(nameA, a);
  return bare(nameA) || bare(nameB) ? `pages ${Math.min(a, b)}–${Math.max(a, b)} of the file` : `pp. ${nameA}–${nameB}`;
}

/** The open questions of one shelf as plain text: a first line, then each book's name over its questions, one to a line.
 *  books: [{ title, author, questions: [{ t, q, at }] }], `at` as pageWords gives it. Books without questions are left out. */
export function questionsText(shelf, books) {
  const out = [shelf ? `Open questions: ${oneLine(shelf)}` : 'Open questions'];
  for (const b of books) {
    if (!b.questions.length) continue;
    out.push('', [b.author, b.title].filter(Boolean).map(oneLine).join(', '));
    for (const x of b.questions) out.push(`- ${oneLine(x.t)} (${x.at}${x.q ? `, on “${cut(oneLine(x.q), 160)}”` : ''})`);
  }
  return out.join('\n');
}

/** What was written down from memory, under one line that says what it is. */
export function recallText({ title, author, part, pages, text }) {
  const book = [author, title].filter(Boolean).map(oneLine).join(', ');
  return `What I recall of “${oneLine(part)}” (${book}, ${pages}), written from memory with the book shut:\n\n${String(text ?? '').trim()}`;
}

/** Words fit for a file's name: nothing a disk refuses, no rows of spaces, no dot or space at either end, not too long. */
export const fileWords = (s, max = 60) =>
  String(s ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[ .]+|[ .]+$/g, '')
    .slice(0, max)
    .replace(/[ .]+$/, '');

/** What a part's pages are called as a file: "<book>, <part> (51–80).pdf". */
export function pagesName(meta, part, pages) {
  const book = fileWords(meta.title) || fileWords(String(meta.fileName ?? '').replace(/\.(?:pdf|epub|txt|text|md|markdown)$/i, '')) || 'Book';
  const p = fileWords(part);
  const range = fileWords(String(pages ?? '').replace(/[()]/g, ''), 24);
  return `${book}${p && p !== book ? `, ${p}` : ''}${range ? ` (${range})` : ''}.pdf`;
}

// ------------------------------------------------------------------ the mark of a question
/** A question mark in the middle of a slip of side `s` px; the canvas stands at the slip's middle already (notes.js,
 *  drawNote). It is the one in the help icon (icons.js), 24 units to its box, one unit here a twentieth of the slip: so
 *  it stays clear of the edges and of the corner that is turned up. */
export function askMark(ctx, s, colour) {
  const f = 0.05 * s;
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = Math.max(1.5, 1.75 * f);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(0.098 * f, -2.728 * f, 2.6 * f, -3.1053, 1.0903); // the hook: from its left end over the top, round to the lower right
  ctx.bezierCurveTo(0.4 * f, 0.078 * f, 0, 0.578 * f, 0, 1.378 * f); // … and down into the stem
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 4.278 * f, 1.2 * f, 0, 2 * Math.PI);
  ctx.fill();
}

// ------------------------------------------------------------------ pages as a PDF
/** A page's links to other places in the same book are taken off it. Copied along, each would bring the page it leads to
 *  into the new file, with that page's own links, and so on. Links out into the web stay. → how many went. */
export function unlink(lib, page) {
  const { PDFName, PDFArray, PDFDict } = lib;
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (!annots) return 0;
  let gone = 0;
  for (let i = annots.size() - 1; i >= 0; i--) {
    let a = null;
    try {
      a = annots.lookupMaybe(i, PDFDict);
    } catch {
      continue; // (not a dictionary: none of ours)
    }
    if (!a || a.get(PDFName.of('Subtype')) !== PDFName.of('Link')) continue;
    let act = null;
    try {
      act = a.lookupMaybe(PDFName.of('A'), PDFDict);
    } catch {}
    if (a.has(PDFName.of('Dest')) || (act && act.get(PDFName.of('S')) === PDFName.of('GoTo'))) {
      annots.remove(i);
      gone++;
    }
  }
  return gone;
}

/** Every page but those kept (their places in the file, from 0) is emptied. A kept page can lead to another in more ways
 *  than a link (a form's field that shows on several pages, the thread of an article): whatever does then brings a bare
 *  leaf along, not that page's print and pictures. */
export function hollow(lib, src, keep) {
  const { PDFName } = lib;
  const stay = new Set(['Type', 'Parent', 'MediaBox'].map((k) => PDFName.of(k)));
  src.getPages().forEach((page, i) => {
    if (keep.has(i)) return;
    for (const key of page.node.keys()) if (!stay.has(key)) page.node.delete(key);
    page.node.set(PDFName.of('Resources'), src.context.obj({})); // (none of its own: or it would bring its parents')
  });
}

/** Pages `from` … `to` of `src` (a pdf-lib document; it is changed on the way: its other pages are emptied and inner
 *  links are taken off, so it is not to be used or saved afterwards) as the bytes of a new PDF. Either end may be the larger, and both are held within the book.
 *  rtl: a book that is read from its last page (textbook.js) comes out in reading order, marked as read from the right. */
export async function cutPages(lib, src, from, to, { rtl = false, title = '' } = {}) {
  const { PDFDocument, ReadingDirection } = lib;
  const n = src.getPageCount();
  const a = Math.max(1, Math.min(from, to));
  const b = Math.min(n, Math.max(from, to));
  if (!(a <= b)) throw new Error('These pages are not in the book');
  const idx = [];
  for (let p = a; p <= b; p++) idx.push(p - 1);
  if (rtl) idx.reverse();
  hollow(lib, src, new Set(idx));
  for (const i of idx) unlink(lib, src.getPage(i));
  const out = await PDFDocument.create();
  // (in one go: what the pages share, a typeface or a picture, is then in the new file once)
  for (const page of await out.copyPages(src, idx)) out.addPage(page);
  if (title) out.setTitle(title);
  if (rtl) out.catalog.getOrCreateViewerPreferences().setReadingDirection(ReadingDirection.R2L);
  return out.save();
}

/** A stored file's bytes, read piece by piece so that it can be said how far along it is. */
async function bytesOf(blob, step) {
  const PIECE = 16 << 20;
  const out = new Uint8Array(blob.size);
  for (let at = 0; at < blob.size; at += PIECE) {
    out.set(new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer()), at);
    step(Math.min(1, (at + PIECE) / blob.size));
  }
  return out;
}

/** Pages `from` … `to` (PDF pages, counted from 1) of a book in the library as a PDF file of their own, without your
 *  marks. part: what the part is called, pages: what its pages are called ("51–80"), both for the file's name;
 *  step(0 … 1): how far along it is. Throws with a plain sentence when it cannot be done. */
export async function pagesPdf(meta, from, to, { part = '', pages = '', step = () => {} } = {}) {
  const [lib, store, { loadPdf }] = await Promise.all([import('../../vendor/pdf-lib/pdf-lib.esm.min.js'), import('../store.js'), import('../pdfcrypt.js')]);
  step(0.02);
  const blob = await store.getFile(meta.id);
  if (!blob) throw new Error('The PDF file is missing'); // (as the export of a whole book says it: library.js)
  let bytes = await bytesOf(blob, (f) => step(0.02 + 0.58 * f));
  const src = await loadPdf(lib, bytes);
  bytes = null; // (pdf-lib keeps its own copy of what it read: the file's bytes can go)
  step(0.8);
  const a = Math.min(from, to);
  const b = Math.max(from, to);
  const out = await cutPages(lib, src, a, b, { rtl: !!meta.rtl, title: [meta.title, part !== meta.title && part].filter(Boolean).join(', ') });
  step(1);
  return new File([out], pagesName(meta, part, pages || (a === b ? `${a}` : `${a}–${b}`)), { type: 'application/pdf' });
}
