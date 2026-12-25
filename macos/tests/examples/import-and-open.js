// Example driver script: add a book, open it, turn a page with a real key, take a picture.
//
//   "macos/build.noindex/Study Shelf.app/Contents/MacOS/Folio" --profile example --run-js macos/tests/examples/import-and-open.js --out "$TMPDIR/folio-example"
//   "macos/build.noindex/Study Shelf.app/Contents/MacOS/Folio" --delete-profile example
//
// The file is the body of an async function. `h` is the test helper, `window.folio` the page's app.
// What it returns lands in <out>/result.json under "result"; a throw, or { ok: false }, fails the run (exit 1).

const app = window.folio;

// a file from macos/tests/fixtures/, through the page's own import; resolves with the book's entry in the library
const book = app.metas.find((m) => m.fileName === 'fixture-outline.pdf') || (await h.importFixture('fixture-outline.pdf'));
h.assert(book.pages === 40, `expected 40 pages, got ${book.pages}`);

// open it the way the page does (folio.openBookById), and wait until it lies open and at rest
await h.openBook(book, 1);

// a real key press: wait for what it is meant to do rather than for a fixed time
const before = JSON.stringify(app.reader.spreadPages());
await h.key('ArrowRight');
await h.waitFor(() => JSON.stringify(app.reader.spreadPages()) !== before, 5000, 'the page to turn');
await h.atRest();

// the page's text, to check against
const text = app.reader.text;
text.hurry();
await h.waitFor(() => text.ready, 20000, "the book's text");
const here = app.reader.spreadPages();
h.check('the page turned to 2|3', here.left === 2 && here.right === 3, JSON.stringify(here));
h.check('page 2 has its marker word', String(text.pages[1]).includes('marker002'));

// <out>/example-spread.png: the page as WebKit paints it, WebGL included
const picture = await h.snap('example-spread', { scale: 1 });

return { ok: h.checks.every((c) => c.pass), book: book.title, outline: book.outline.length, here, picture, checks: h.checks };
