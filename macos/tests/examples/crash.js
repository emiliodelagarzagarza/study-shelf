// Example driver script: the page's process dies; the app starts the page again.
//
//   "macos/build.noindex/Study Shelf.app/Contents/MacOS/Folio" --profile example --run-js macos/tests/examples/crash.js --out "$TMPDIR/folio-example"
//
// h.native('crashPage') kills the web content process. This script goes down with it, so nothing after that line
// runs. When the app has the page up again the run ends by itself:
//   result.json: { ok: true, result: { recovered: true, seconds, page: { books, native, hidden, url } } }
// With { times: 4, retryAfter: 4 } it is killed four times in a row: after the fourth the app stops starting it
// and tries once more by itself, here after four seconds (a minute outside tests).

const app = window.folio;
if (!app.metas.length) await h.importFixture('fixture-plain.pdf');
h.log(`${app.metas.length} book(s) in the library; ending the page's process now`);
await h.native('crashPage');
// (never gets further; the wait is held on to, so that WebKit does not take it for one that nothing can end)
await new Promise((resolve) => (window.__folioExampleHeld = resolve));
