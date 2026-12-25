// timeout 80
// provokes Error: transaction aborted
// A text is to be set anew and there is no room for it: the book stays as it was, on the disk too, with its note, its card
// and its own part, and the bar names the pages that lie open. With room again it goes.
const m = await read('fixture-book.txt', 21);
const n = reader.spreadPages().right || reader.spreadPages().left;
const t = await h.waitFor(() => reader.text.words(n), 8000, 'the words of the page');
const flat = t.str.replace(/\n/g, ' ');
const some = t.lines.map((l) => /[a-z]{6,}/.exec(flat.slice(l.a, l.b))).find((x) => x && flat.indexOf(x[0]) === flat.lastIndexOf(x[0]))[0];
await pickUp(n, some);
await press('#picked [data-act="note"]');
await h.sleep(400);
await h.type('a note');
await h.key('Escape');
await h.sleep(400);
await app.study.addCard({ book: m.id, page: n, front: { t: 'Where?' }, back: { t: some }, v: 0.3, u: 0.5 });
app.study.addOwn(reader.meta, { title: 'My own part', from: n, to: n + 1 });
await h.sleep(900);
const said = () => words('#rb-pages').replace(/\s/g, '');
const lies = () => Object.values(reader.spreadPages()).filter(Boolean).map((p) => reader.pageName(p)).join('–');
const now = () => [reader.doc.numPages, reader.meta.pages, reader.meta.notes.map((x) => x.page), app.study.cardsOf(m.id).map((c) => [c.page, c.v]), app.study.rec(m.id).own.map((o) => [o.from, o.to]), lies()];
const disk = async () => {
  const [b, f] = [(await stored('folio-library', 'books')).find((x) => x.id === m.id), (await stored('folio-library', 'files')).find((x) => x.id === m.id)];
  return [b.pages, f.map.lines.length];
};
const was = [now(), await disk()];
const room = { none: true };
const put = IDBObjectStore.prototype.put;
IDBObjectStore.prototype.put = function (...a) {
  const r = put.apply(this, a);
  if (room.none && this.name === 'files') r.addEventListener('success', () => this.transaction.abort()); // (as WebKit does it when the disk is full)
  return r;
};
ui.openType(reader.meta);
await h.sleep(1000);
const larger = async () => {
  const f = $('#ty-steps [data-k="size"]');
  f.value = f.max;
  for (const type of ['input', 'change']) f.dispatchEvent(new Event(type, { bubbles: true }));
  await h.sleep(400);
  await h.waitFor(() => !ui.type.busy && reader.isOpen && reader.phase === 'reading' && reader.doc, 30000, 'the book to lie open again');
  await h.sleep(900);
};
await larger();
h.check('no room: it says so', /could not be set/.test(words('#toast')), words('#toast'));
same('… and the book is as it was, here and on the disk', [now(), await disk()], was);
same('… and the bar names the pages that lie open', said(), lies());
room.none = false;
await larger();
const [pages, file] = await disk();
h.check('with room it is set anew', pages === file && pages > was[1][0] && reader.meta.pages === pages, [was[1], pages, file]);
h.check('… and the note is with its word', (await textOf(reader.meta.notes[0].page)).includes(some), reader.meta.notes[0].page);
