// timeout 100
// A text book as an older Folio could leave it: it was to be set anew and was refused, but its record had gone ahead already. Its
// pages and places are those of the new setting, its file and what is marked on its pages those of the old one. Opened now, it
// is set as its record says, by itself, and all of it is on its words again.
const s = app.study;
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
await pickUp(n, some);
await press('#picked [data-mark="yellow"]');
await h.sleep(500);
await s.addCard({ book: m.id, page: n, front: { t: 'Where?' }, back: { t: some }, v: 0.3, u: 0.5 });
s.addOwn(reader.meta, { title: 'My own part', from: n, to: n + 1 });
reader.setBookmark(reader.s, { name: 'here', color: 'red' });
await h.sleep(900);

/** Records of one store of the library, read or written past the app. */
const lib = (store, mode, work) =>
  new Promise((ok, no) => {
    const q = indexedDB.open('folio-library');
    q.onerror = () => no(q.error);
    q.onsuccess = () => {
      const tx = q.result.transaction(store, mode);
      const r = work(tx.objectStore(store));
      tx.oncomplete = () => (q.result.close(), ok(r && r.result));
      tx.onabort = () => (q.result.close(), no(tx.error));
    };
  });
const copy = async (b) => new Blob([await b.arrayBuffer()], { type: b.type });
const file = await lib('files', 'readonly', (x) => x.get(m.id));
const old = { ...file, blob: await copy(file.blob), src: await copy(file.src) };
const marks = (await lib('marks', 'readonly', (x) => x.getAll())).filter((x) => x.bookId === m.id);
const where = () => [reader.meta.pages, reader.meta.notes.map((x) => x.page), s.cardsOf(m.id).map((c) => c.page), s.rec(m.id).own.map((o) => [o.from, o.to]), reader.meta.bookmarks, reader.meta.flagNames];
const was = where();
await app.resetText(m.id, { ...m.text.choice, style: m.text.style, size: 4, lead: 3 });
await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && reader.meta.pages !== was[0], 20000, 'the book to lie open again');
await still();
await h.sleep(900);
const now = where();
h.log(`before ${JSON.stringify(was)}, set anew ${JSON.stringify(now)}`);
await shut();
await h.sleep(500);
// … and the file and the strokes as they were before it
await lib('files', 'readwrite', (x) => x.put(old));
await lib('marks', 'readwrite', (x) => {
  const all = x.getAllKeys();
  all.onsuccess = () => {
    for (const k of all.result) if (String(k).startsWith(`${m.id}|`)) x.delete(k);
    for (const k of marks) x.put(k);
  };
});

app.openBookById(m.id);
await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && reader.doc, 20000, 'the book to open');
const first = [reader.meta.pages, reader.doc.numPages];
h.check('its file has other pages than its record says', first[0] !== first[1], first);
await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && reader.doc && reader.doc.numPages === reader.meta.pages, 20000, 'it to be set as its record says');
await still();
reader.text.hurry();
await h.waitFor(() => reader.text.ready, 20000, 'its text');
await h.sleep(900);
same('it is set as its record says, and nothing in the record has moved', where(), now);
const [note] = reader.meta.notes;
h.check('the note is with its word', (await textOf(note.page)).includes(some), note.page);
const lit = [...reader.ink.marks].filter(([, l]) => l.length).map(([p]) => p);
h.check('what was highlighted is with it too', lit.length === 1 && (await textOf(lit[0])).includes(some), lit);
h.check('and so is the card', (await textOf(s.cardsOf(m.id)[0].page)).includes(some), s.cardsOf(m.id)[0].page);
h.check('it can be read to its end', (await textOf(reader.meta.pages)).length > 0, reader.meta.pages);
const [b, f] = [(await stored('folio-library', 'books')).find((x) => x.id === m.id), (await stored('folio-library', 'files')).find((x) => x.id === m.id)];
same('on the disk they agree', [b.pages, f.map.lines.length], [now[0], now[0]]);
await h.snap('mended', { scale: 0.7 });
