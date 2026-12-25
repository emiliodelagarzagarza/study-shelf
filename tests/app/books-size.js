// timeout 120
// WebKit's storage process ends while a PDF comes in: its record still says how large the file is, and the same file is known
// when it comes in once more. (Before, a file whose Blob was lost on the way was one of no size, and came in twice.)
const paths = [h.fixturePath('fixture-textbook.pdf')];
const get = async () => window.__folioNativeInternal.fileFromItem((await h.native('fileItems', { paths }))[0]);
const size = (await get()).size;
const said = [];
const say = ui.toast.bind(ui);
ui.toast = (t, ms, done, ...x) => (done == null && said.push(String(t)), say(t, ms, done, ...x));
let came = 0;
for (const d of [30, 60, 100, 160]) {
  for (const m of [...app.metas]) await app.removeBook(m);
  const f = await get();
  const coming = app.addFiles([f]);
  await h.sleep(d);
  await h.native('loseStorage');
  await coming;
  await h.waitFor(() => !app.importing, 30000, 'the file');
  await h.sleep(300);
  const [b] = await stored('folio-library', 'books');
  if (!b) {
    h.log(`lost after ${d} ms: it did not come in, and that is said: ${JSON.stringify(said.splice(0))}`);
    continue;
  }
  came++;
  same(`lost ${d} ms after it was dropped: the record has the size of the file`, b.size, size);
  await app.addFiles([await get()]);
  await h.waitFor(() => !app.importing, 30000, 'the same file');
  await h.sleep(200);
  same('and the same file does not come in twice', app.metas.length, 1);
}
h.check('it came in at least once', came > 0, came);
