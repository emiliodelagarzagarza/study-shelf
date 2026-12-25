// timeout 120
// provokes import
// WebKit's storage process ends while a backup is brought back, and the chosen file is lost with it: that is said in plain
// words, what had come in stands on the shelf, and the file chosen once more brings the rest, the cards too, and nothing twice.
const s = app.study;
const toasts = [];
const say = ui.toast.bind(ui);
ui.toast = (t, ...x) => (toasts.push(String(t)), say(t, ...x));
const a = await book('fixture-outline.pdf');
const b = await book('pset.pdf');
await book('fixture-book.txt');
await s.addCard({ book: a.id, page: 3, front: { t: 'A1' }, back: { t: 'x' } });
await s.addCard({ book: b.id, page: 1, front: { t: 'B1' }, back: { t: 'x' } });
await h.sleep(500);
const { makeBackup } = await import('/js/backup.js');
const bytes = await (await makeBackup(app.metas, undefined, s)).arrayBuffer();
const store = await import('/js/store.js');
const cards = () => [...s.cards.values()].map((c) => c.front.t).sort();
const lose = async () => {
  await h.native('loseStorage');
  await h.sleep(400);
};
/** How many books there are in the list, on the shelf and on the disk; and those of them whose file cannot be read. */
const here = async () => {
  const kept = await store.listBooks();
  const bad = [];
  for (const m of kept) {
    const pdf = await store.bytesOf(m.id).catch((e) => ({ byteLength: e.name }));
    if (!pdf || pdf.byteLength !== m.size) bad.push([m.title, pdf && pdf.byteLength]);
  }
  return [app.metas.length, app.shelf.entries.length, kept.length, ...bad];
};
/** Choose the backup. → what was said at the end. */
const bring = async () => {
  toasts.length = 0;
  await app.bringBack(new File([bytes.slice(0)], 'Folio.zip', { type: 'application/zip' }));
  await h.sleep(700);
  return toasts[toasts.length - 1];
};
const empty = async () => {
  await app.removeBooks(app.metas.filter((m) => m.fileName !== 'fixture-plain.pdf'));
  await h.sleep(400);
};
await book('fixture-plain.pdf'); // (one that is not in the backup: it stays, so that the page is not loaded anew at the end)
const SAID = 'Import failed: the file can no longer be read. Choose it once more';

// ---- before its list was read
await empty();
{
  toasts.length = 0;
  const file = new File([bytes.slice(0)], 'Folio.zip', { type: 'application/zip' });
  await lose();
  await app.bringBack(file);
  await h.sleep(300);
  same('lost before it was looked at: that is said', toasts[toasts.length - 1], SAID);
  same('and nothing came in', await here(), [1, 1, 1]);
}

// ---- after the first book
{
  const put = IDBObjectStore.prototype.put;
  let had = 0;
  let gone = null;
  IDBObjectStore.prototype.put = function (...x) {
    if (this.name === 'covers' && ++had === 1) this.transaction.addEventListener('complete', () => (gone = lose()));
    return put.apply(this, x);
  };
  const said = await bring();
  IDBObjectStore.prototype.put = put;
  await gone;
  const n = app.metas.length;
  h.log(`${n - 1} of 3 came in; ${said}`);
  if (n < 4) same('lost among the books: that is said', said, SAID);
  same('what had come in stands on the shelf, whole', await here(), [n, n, n]);
}

// ---- after the last book, before the cards
{
  const take = s.takeBack;
  s.takeBack = async function (...x) {
    delete s.takeBack;
    await lose();
    return take.apply(this, x);
  };
  await empty();
  const said = await bring();
  same('lost before the cards were read: that is said too', said, '3 added, but its cards and study records could not be read. Choose it once more');
  same('the books are there', await here(), [4, 4, 4]);
  same('without their cards', cards(), []);
}

// ---- and once more
same('chosen once more', await bring(), '0 added, 3 already here');
same('each book is there once', await here(), [4, 4, 4]);
same('and the cards', cards(), ['A1', 'B1']);
