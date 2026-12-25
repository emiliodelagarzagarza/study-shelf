// timeout 100
// A backup and other files are dropped together into an empty library. The settings that come with the backup count from a
// new start of the page: that waits until the rest has come in too, and nothing of it is lost.
const { makeBackup } = await import('/js/backup.js');
for (const f of ['fixture-outline.pdf', 'pset.pdf']) await book(f);
const zip = new File([await (await makeBackup(app.metas, undefined, app.study)).arrayBuffer()], 'Folio.zip', { type: 'application/zip' });
const take = async (name) => {
  const [item] = await h.native('fileItems', { paths: [h.fixturePath(name)] });
  return window.__folioNativeInternal.fileFromItem(item);
};
await app.removeBooks([...app.metas]);
await h.sleep(400);
same('the library is empty', app.metas.length, 0);
let anew = null;
app.startAnew = () => (anew = [app.importing, app.anew]); // (the page would go, and this script with it)
app.addFiles([zip, await take('fixture-plain.pdf'), await take('pset.pdf'), await take('article.pdf')]);
await h.waitFor(() => anew, 40000, 'the new start');
same('it comes when all is in, and says all of it', anew, [0, ['2 added. And then: 2 added, 1 already here', 9000]]);
same('everything is there, once', (await stored('folio-library', 'books')).map((m) => m.fileName).sort(), ['article.pdf', 'fixture-outline.pdf', 'fixture-plain.pdf', 'pset.pdf']);
// a book opened meanwhile is not shut under your eyes
await app.removeBooks([...app.metas]);
app.anew = anew = null;
await h.sleep(400);
const plain = await take('fixture-plain.pdf');
const go = { on: false };
const take0 = app.takeFiles;
app.takeFiles = async function (...a) {
  await h.waitFor(() => go.on, 30000, 'the book to lie open');
  return take0.apply(this, a);
};
app.addFiles([zip, plain]);
await h.waitFor(() => app.metas.length === 2 && app.importing === 1, 30000, 'the backup');
await h.sleep(200);
app.openBookById(app.metas[0].id);
await h.waitFor(() => reader.isOpen && reader.phase === 'reading', 20000, 'the book to lie open');
go.on = true;
await h.waitFor(() => !app.importing, 30000, 'the rest');
await h.sleep(300);
same('not while a book is open', anew, null);
await shut();
await h.waitFor(() => anew, 5000, 'the new start');
same('but when it is shut', anew[0], 0);
// a backup alone: at once
await app.removeBooks([...app.metas]);
app.anew = anew = null;
await h.sleep(400);
await app.addFiles([zip]);
await h.waitFor(() => anew, 10000, 'the new start');
same('a backup alone', anew, [0, ['2 added', 3000]]);
