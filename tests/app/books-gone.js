// timeout 110
// A book is removed while something of it is still under way: its text being set anew, a page's marks, its place. It is gone
// then, and does not come back at the next start.
const store = await import('/js/store.js');
const long = `# A long text\n\n${Array.from({ length: 900 }, (_, i) => `${i % 60 ? '' : `## Chapter ${i / 60 + 1}\n\n`}Paragraph ${i}: the heap keeps the smallest key at its root, and every parent is no larger than its children, so that the next one is always there.`).join('\n\n')}\n`;
await book('pset.pdf');
const said = [];
const toast0 = ui.toast.bind(ui);
ui.toast = (...a) => (a[2] == null && said.push(String(a[0])), toast0(...a));
const left = async (id) => [
  (await stored('folio-library', 'books')).filter((b) => b.id === id).length,
  (await stored('folio-library', 'files')).filter((b) => b.id === id).length,
  (await stored('folio-library', 'marks')).filter((x) => x.bookId === id).length,
  app.metas.filter((m) => m.id === id).length,
];
const pen = [{ tool: 'pen', c: [17, 34, 51], a: 0.96, w: 0.003, tip: 'round', pts: [0.2, 0.2, 0.7, 0.2], wf: [1, 1] }];
let size = 2;
for (const wait of [0, 60, 150, 260]) {
  await app.addFiles([new File([long], 'long.md', { type: 'text/markdown' })]);
  const m = await h.waitFor(() => !app.importing && app.metas.find((x) => x.fileName === 'long.md'), 30000, 'the text');
  for (let p = 2; p < 30; p++) await store.putMarks(m.id, p, pen);
  // (the list is asked for the book when its text begins to be set, and again when it has been set and is to be written)
  const list = app.metas;
  const go = { asked: 0, removed: null };
  list.find = function (f) {
    const hit = Array.prototype.find.call(this, f);
    if (hit && hit.id === m.id && ++go.asked === 2) setTimeout(() => (go.removed = app.removeBook(hit)), wait);
    return hit;
  };
  said.length = 0;
  const how = await app.resetText(m.id, { style: m.text.style, size: (size = size === 2 ? 5 : 2) }).then(() => 'done', (e) => String(e));
  await h.waitFor(() => !!go.removed, 4000, 'the removal');
  await go.removed;
  delete list.find;
  // what was still to be saved of it comes late
  await store.putMarks(m.id, 3, pen);
  await store.putBook(m);
  await store.putBooks([m]);
  await h.sleep(300);
  same(`removed ${wait} ms after its text was set: nothing is left of it`, await left(m.id), [0, 0, 0, 0]);
  same('nothing went wrong, and nothing is said', [how, said], ['done', []]);
  await app.loadLibrary();
  same('it is not there when the library is read again', app.metas.map((x) => x.fileName), ['pset.pdf']);
}
// the same book from a backup: it is there again, and is saved like any other
const { makeBackup } = await import('/js/backup.js');
const m = app.metas[0];
const file = new File([await (await makeBackup(app.metas, undefined, app.study)).arrayBuffer()], 'Folio.zip', { type: 'application/zip' });
await book('fixture-plain.pdf');
await app.removeBook(m);
await app.bringBack(file);
await h.sleep(600);
const back = app.metas.find((x) => x.fileName === 'pset.pdf');
h.check('brought back from a backup it has the id it had', !!back && back.id === m.id, back && [back.id, m.id]);
back.title = 'Back again';
await store.putBook(back);
await store.putMarks(back.id, 1, pen);
same('and what is changed in it is kept', [(await stored('folio-library', 'books')).find((b) => b.id === m.id).title, (await stored('folio-library', 'marks')).filter((x) => x.bookId === m.id).length], ['Back again', 1]);
