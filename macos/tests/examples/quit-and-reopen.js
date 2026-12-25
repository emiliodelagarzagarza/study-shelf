// Example driver script: leave the app the way a person does, and look at what the next launch finds.
//
//   F="macos/build.noindex/Study Shelf.app/Contents/MacOS/Folio"
//   "$F" --profile example --run-js macos/tests/examples/quit-and-reopen.js --out "$TMPDIR/folio-example"/1
//   "$F" --profile example --run-js macos/tests/examples/quit-and-reopen.js --out "$TMPDIR/folio-example"/2 --arg phase=again
//   "$F" --delete-profile example
//
// h.quit(value, 'close' | 'terminate') ends the run: the window is closed (or the app told to quit), the page is
// asked to save and waited for (three seconds at most), files still being saved are waited for, the app exits.
// `value` becomes the result, with .quit = { by, savedInMilliseconds, flushed }.

const app = window.folio;
const KEEP = 'folio.test.example'; // (keys named folio.test… are left out of the page's own backup)

if (h.args.phase !== 'again') {
  const book = app.metas.find((m) => m.fileName === 'fixture-outline.pdf') || (await h.importFixture('fixture-outline.pdf'));
  // (no page given: where it was left. Opened at a page, the book would keep the old place: "a look elsewhere")
  await h.openBook(book);
  for (let i = 0; i < 3; i++) {
    const before = JSON.stringify(app.reader.spreadPages());
    await h.key('ArrowRight');
    await h.waitFor(() => JSON.stringify(app.reader.spreadPages()) !== before, 5000, 'the page to turn');
  }
  const left = app.reader.spreadPages();
  localStorage.setItem(KEEP, JSON.stringify(left));
  // The page saves the place 0.6 s after the last turn. The app is gone before that: only the save it is asked
  // for while quitting can have kept it.
  await h.quit({ ok: true, left });
}

const left = JSON.parse(localStorage.getItem(KEEP) || 'null');
h.assert(left, 'run this first without --arg phase=again');
const book = app.metas.find((m) => m.fileName === 'fixture-outline.pdf');
h.assert(book, 'the book is gone');
// (h.openBook waits until the book is at rest: it opens with its last leaves still flying in, and until they are
// down spreadPages() is short of the place)
await h.openBook(book);
const here = app.reader.spreadPages();
h.check('the book opens where it was left', here.left === left.left && here.right === left.right, `left at ${left.left}|${left.right}, opens at ${here.left}|${here.right}`);
return { ok: h.checks.every((c) => c.pass), left, here };
