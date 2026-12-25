// timeout 100
// provokes import
// A backup of three books is brought back and there is no room for all of them. What had come in stands on the shelf at
// once, also after a book that lay open is shut, and with room again the rest comes in and nothing twice.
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
const file = new File([await (await makeBackup(app.metas, undefined, s)).arrayBuffer()], 'Folio.zip', { type: 'application/zip' });
const put = IDBObjectStore.prototype.put;
/** The write of a file after the first `n` is given up as a whole, as WebKit does it when the disk is full. */
const roomFor = (n) => {
  let had = 0;
  IDBObjectStore.prototype.put = function (...x) {
    const r = put.apply(this, x);
    if (this.name === 'files' && ++had > n) this.transaction.abort();
    return r;
  };
};
const count = async () => [app.metas.length, app.shelf.entries.length, (await stored('folio-library', 'books')).length];
const bring = async (said) => {
  toasts.length = 0;
  app.bringBack(file);
  await h.waitFor(() => toasts.some((x) => said.test(x)), 15000, String(said));
  await h.sleep(900);
  IDBObjectStore.prototype.put = put;
};
await app.removeBooks([...app.metas]);
await h.sleep(400);
roomFor(1);
await bring(/failed/);
same('into an empty library: the list, the shelf and the disk all have the one that came in', await count(), [1, 1, 1]);
const m = await read(app.metas[0].fileName, 1);
roomFor(1);
await bring(/failed/);
h.check('while a book lies open: it is still the one in the list', app.metas.find((x) => x.id === m.id) === reader.meta);
await shut();
await h.sleep(900);
same('and once it is shut the next one is there too', await count(), [2, 2, 2]);
await bring(/added/);
same('with room again: three books, each once', await count(), [3, 3, 3]);
same('and their cards', [...s.cards.values()].map((c) => c.front.t).sort(), ['A1', 'B1']);
