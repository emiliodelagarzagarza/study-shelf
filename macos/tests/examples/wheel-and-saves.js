// Example driver script: the wheel and the trackpad, and how a save ends when its panel is cancelled.
//
//   F="macos/build.noindex/Study Shelf.app/Contents/MacOS/Folio"
//   "$F" --profile example --run-js macos/tests/examples/wheel-and-saves.js --out "$TMPDIR/folio-example"
//   "$F" --delete-profile example
//
// h.wheel sends a real scroll event (a mouse wheel; with { phase }, two fingers on the trackpad); h.swipe a whole
// two-finger swipe. h.native('saveOptions', { answers: ['cancel'] }) answers the next save panel with Cancel
// ('fail': with a place that cannot be written). Without it a test's saves land in <out>/saved/.

const app = window.folio;
for (const name of ['fixture-outline.pdf', 'fixture-plain.pdf']) {
  if (!app.metas.some((m) => m.fileName === name)) await h.importFixture(name);
}
const at = () => (app.currentMeta() || {}).fileName;
const moves = (from, ms) => h.waitFor(() => at() !== from, ms, 'the shelf to move').then(() => true, () => false);

// along the shelf with the wheel (whichever way there is a book to go to), and back with two fingers
const from = at();
let way = 1;
await h.wheel(640, 500, 300, 0);
if (!(await moves(from, 2500))) {
  way = -1;
  await h.wheel(640, 500, -300, 0);
  h.assert(await moves(from, 5000), 'the wheel did not move the shelf');
}
const to = at();
await h.sleep(700);
await h.swipe(640, 500, -300 * way, 0);
await h.waitFor(() => at() === from, 5000, 'the shelf to move back');

// a save whose panel is cancelled, then one that is saved
const native = window.folioNative;
await h.native('saveOptions', { answers: ['cancel'] });
const cancelled = await native.saveFile(new Blob(['not wanted']), 'not-wanted.txt');
const saved = await native.saveFile(new Blob(['wanted']), 'wanted.txt');
const text = saved.saved ? await h.native('readText', { path: saved.path }) : null;

return { ok: to !== from && cancelled.saved === false && saved.saved === true && text === 'wanted', shelf: [from, to], cancelled, saved: saved.path };
