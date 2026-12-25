// Folio for macOS, driver example: a large file from the page to the app (folioNative.saveFile) and back (a
// one-time address, as for a file opened from the Finder), with SHA-256 taken on both sides.
//
//   Folio --profile example --run-js macos/tests/examples/big-file.js --out "$TMPDIR/folio-example" [--arg mb=320]
//
// The file lands in <out>/saved/ (a test never shows a save panel) and is removed again here.

const MB = 1024 * 1024;
const size = Number(h.args.mb || 320) * MB + 12345; // (not a whole number of the 8 MB pieces it is sent in)
const words = new Uint32Array(Math.ceil(size / 4));
for (let i = 0; i < words.length; i++) words[i] = Math.imul(i, 2654435761) ^ (i >>> 7);
const bytes = new Uint8Array(words.buffer, 0, size);
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
const inPage = hex(await crypto.subtle.digest('SHA-256', bytes));

// page -> app
let t = performance.now();
const saved = await window.folioNative.saveFile(new Blob([bytes]), 'big-file.bin');
const toAppMs = Math.round(performance.now() - t);
h.assert(saved && saved.saved, 'not saved: ' + JSON.stringify(saved));
const inApp = await h.native('sha256', { path: saved.path });
h.check('the app has the same bytes', inApp.sha256 === inPage && inApp.size === size, `${inApp.size} bytes in ${toAppMs} ms`);

// app -> page
const [item] = await h.native('fileItems', { paths: [saved.path] });
t = performance.now();
const response = await fetch(`folio://app/__native/open/${item.token}`);
const back = await response.arrayBuffer();
const toPageMs = Math.round(performance.now() - t);
h.check('the page gets the same bytes back', hex(await crypto.subtle.digest('SHA-256', back)) === inPage, `${back.byteLength} bytes in ${toPageMs} ms; Content-Length ${response.headers.get('content-length')}`);

await h.native('remove', { path: saved.path }); // (only files in the run's own folder can be removed this way)
return { ok: h.checks.every((c) => c.pass), size, toAppMs, toPageMs, sha256: inPage };
