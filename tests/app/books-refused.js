// timeout 150
// Nothing can be written for a while, as with a full disk: every change says so, stands all the same, is there when the book is
// opened again, and is written as soon as that can be done, without being made once more.
const s = app.study;
await h.waitFor(() => s.loaded, 5000, 'the records');
const m = await read('fixture-outline.pdf', 6);
await book('article.pdf');
const said = [];
const say = ui.toast.bind(ui);
ui.toast = (t, ...x) => (said.push(String(t)), say(t, ...x));
const put = IDBObjectStore.prototype.put;
let refuse = false;
let tried = 0;
IDBObjectStore.prototype.put = function (...a) {
  const r = put.apply(this, a);
  if (refuse) {
    tried++;
    this.transaction.abort();
  }
  return r;
};
let cut = '';
const step = async (name, how) => {
  said.length = 0;
  await how();
  await h.sleep(900);
  h.check(`${name}: it is said that it could not be saved`, said.some((t) => /could not be saved|cannot be saved/.test(t)), said);
  // (all of it: the end of a long sentence used to be cut off)
  const t = $('#toast span');
  if (t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1) cut = `${t.textContent}: ${t.scrollWidth} × ${t.scrollHeight} in ${t.clientWidth} × ${t.clientHeight}`;
};
const stroke = { tool: 'pen', c: [17, 34, 51], a: 0.96, w: 0.003, tip: 'round', pts: [0.2, 0.2, 0.3, 0.3], wf: [1, 1] };
const row = () => app.metas.find((x) => x.id === m.id);
const kept = async () => (await stored('folio-library', 'books')).find((x) => x.id === m.id);
await h.sleep(900);
refuse = true;
await step('a drawing', async () => {
  reader.ink.marks.set(6, [stroke]);
  reader.ink.save(6);
});
await step('a note', async () => {
  reader.addNote(7, 0.5, 0.5).t = 'Ask on Monday';
  reader.saveNotes();
});
await step('a bookmark', () => h.key('b'));
await step('a ticked chapter', async () => s.tick(reader.meta, s.rows(reader.meta)[1].k, true));
await shut();
app.selectBook(m.id);
await h.sleep(600);
ui.openDetails(row());
await h.waitFor(() => ui.panelMode === 'details', 4000, 'the details');
if (!shown('#f-title')) await press('#panel [data-tab="book"]');
await step('a title', async () => {
  await press('#f-title');
  await h.key('a', { meta: true });
  await h.type('Kept in the end');
  await h.key('Enter');
});
const shelf = app.createShelf('Term');
await step('a shelf', () => app.setBookShelf(row(), shelf.id));
ui.closePanel();
same('nothing of it is stored', [(await kept()).title === 'Kept in the end', (await kept()).shelf ?? null, (await stored('folio-library', 'marks')).length], [false, null, 0]);

await read('fixture-outline.pdf', 6);
same('opened again, the book has all of it', [reader.meta.title, reader.meta.notes.map((n) => n.t), reader.meta.bookmarks.length, (reader.ink.marks.get(6) || []).length, reader.meta.shelfName], ['Kept in the end', ['Ask on Monday'], 1, 1, 'Term']);
await shut();
same('every one of these sentences could be read to its end', cut, '');
said.length = 0;
tried = 0;
await h.sleep(17000);
h.check('it is tried again by itself, quietly', tried > 0 && !said.length, `${tried} ${JSON.stringify(said)}`);

refuse = false;
await h.waitFor(() => said.some((t) => t === 'Everything is saved now'), 40000, 'all of it to be saved');
await h.sleep(300);
const now = await kept();
same('it is said when all of it is saved, and it is', [now.title, now.notes.map((n) => n.t), now.bookmarks.length, now.shelfName], ['Kept in the end', ['Ask on Monday'], 1, 'Term']);
same('the drawing too', (await stored('folio-library', 'marks')).map((x) => [x.page, x.strokes.length]), [[6, 1]]);
same('and the ticked chapter', [Object.keys((await stored('folio-study', 'books')).find((r) => r.id === m.id).done).length, s.safe], [1, true]);

// ---------------------------------------------------------------- a book that cannot be removed
await book('pset.pdf');
await book('fixture-plain.pdf');
await h.sleep(500);
const take = IDBObjectStore.prototype.delete;
let from = 0; // (the removals after so many are refused)
IDBObjectStore.prototype.delete = function (...a) {
  const r = take.apply(this, a);
  if (this.name === 'books' && this.transaction.db.name === 'folio-library' && from-- <= 0) this.transaction.abort();
  return r;
};
const names = () => app.shelf.entries.map((e) => e.meta.fileName).sort();
const files = async () => {
  const there = new Set((await stored('folio-library', 'files')).map((x) => x.id));
  return app.metas.filter((x) => there.has(x.id)).map((x) => x.fileName).sort();
};
const all = names();
ui.openDetails(app.metas.find((x) => x.fileName === 'pset.pdf'));
await h.waitFor(() => ui.panelMode === 'details', 4000, 'the details');
if (!shown('#panel [data-act="remove"]')) await press('#panel [data-tab="book"]');
said.length = 0;
await press('#panel [data-act="remove"]');
await press('#panel [data-act="remove-yes"]');
await h.sleep(900);
h.check('a book that cannot be removed: it is said', said.some((x) => /could not be removed/.test(x)), said);
same('… and it is all there', [names(), await files()], [all, all]);
said.length = 0;
from = 1;
await app.removeBooks(['fixture-plain.pdf', 'pset.pdf', 'article.pdf'].map((f) => app.metas.find((x) => x.fileName === f)));
await h.sleep(600);
IDBObjectStore.prototype.delete = take;
h.check('of several, how many could not be', said.some((x) => /2 of 3 books could not be removed/.test(x)), said);
same('… and what stands on the shelf is what there is', [names(), await files()], [['article.pdf', 'fixture-outline.pdf', 'pset.pdf'], ['article.pdf', 'fixture-outline.pdf', 'pset.pdf']]);
