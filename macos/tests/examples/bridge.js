// Example driver script: window.folioNative, and reading back on the app's side what it did.
//
//   "macos/build.noindex/Study Shelf.app/Contents/MacOS/Folio" --profile example --run-js macos/tests/examples/bridge.js --out "$TMPDIR/folio-example"
//
// In a test nothing asks the person at the computer anything, and nothing of theirs is touched:
//   a save panel   is answered by itself: the file lands in <out>/saved/
//   the clipboard  is a pasteboard of the test's own, read with h.native('pasteboard')
//   an open panel  is answered from a queue: h.native('queueOpenPanel', { paths: [...] })

const native = window.folioNative;
h.assert(native && native.isApp, 'not running inside the app');

// saveFile: a save panel in the app; here straight into <out>/saved/
const note = new Blob(['# Chapter 3\n\nThings to look up again.\n'], { type: 'text/markdown' });
const saved = await native.saveFile(note, 'chapter-3-notes.md');
const onDisk = await h.native('readText', { path: saved.path });
h.check('saveFile wrote the file', saved.saved && onDisk.startsWith('# Chapter 3'), saved.path);

// copyText: no click needed first, unlike navigator.clipboard in a browser
await native.copyText('p. 17: the limit theorems');
const board = await h.native('pasteboard');
h.check('copyText', board.string === 'p. 17: the limit theorems', `pasteboard ${board.name}`);

// copyFile: the file itself on the clipboard (it can be pasted into Mail, Messages, the Finder)
await native.copyFile(note, 'chapter-3-notes.md');
const files = (await h.native('pasteboard')).files;
h.check('copyFile', files.length === 1 && files[0].endsWith('/chapter-3-notes.md'), files[0]);

// setBadge: the red label on the Dock icon
await native.setBadge('2');
h.check('setBadge', (await h.native('badge')).dockTile === '2');
await native.setBadge(null);

return { ok: h.checks.every((c) => c.pass), checks: h.checks };
