// timeout 120
// A text as version 1.0 left it when its type had been changed twice: its record and what is marked on its pages are those of
// the new setting, its file is still that of the one before. Opened, it is set as its record says, and nothing on its pages is
// brought along a second time. Where both settings have as many pages, only the size of the file tells.
const { wordsUnder } = await import('/js/words.js');
const s = app.study;
let n = 0;
const text = Array.from({ length: 330 }, (_, i) => `${i % 30 ? '' : `Chapter ${i / 30 + 1}\n\n`}${Array.from({ length: 34 }, (_, k) => (k % 6 === 3 ? `uq${String(++n).padStart(4, '0')}` : ['under', 'the', 'lamp', 'every', 'field', 'had', 'a', 'quiet', 'road', 'of', 'its', 'own'][(i * 7 + k * 5) % 12])).join(' ')}.`).join('\n\n');
await app.addFiles([new File([text], 'single.txt', { type: 'text/plain' })]);
const m = app.metas.find((x) => x.fileName === 'single.txt');
const rest = async () => {
  await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && !!reader.doc && reader.doc.numPages === reader.meta.pages && reader.fileSize === reader.meta.size, 25000, 'the file to be as its record says');
  await still();
  reader.text.hurry();
  await h.waitFor(() => reader.text.ready, 20000, 'its text');
  await h.sleep(700);
};
const open = async (page) => {
  app.openBookById(m.id, page);
  await rest();
};
const set = async (choice) => {
  await app.resetText(m.id, choice);
  if (reader.isOpen) await rest();
};
const lib = (mode, work) =>
  new Promise((ok, no) => {
    const q = indexedDB.open('folio-library');
    q.onerror = () => no(q.error);
    q.onsuccess = () => {
      const tx = q.result.transaction('files', mode);
      const r = work(tx.objectStore('files'));
      tx.oncomplete = () => (q.result.close(), ok(r.result));
      tx.onabort = () => (q.result.close(), no(tx.error));
    };
  });
/** The file as it lies there now, to be put back later. */
const keep = async () => {
  const f = await lib('readonly', (x) => x.get(m.id));
  const copy = async (b) => new Blob([await b.arrayBuffer()], { type: b.type });
  return { ...f, blob: await copy(f.blob), src: await copy(f.src) };
};
const wordAt = async (p, st) => wordsUnder(await h.waitFor(() => reader.text.words(p), 8000, 'the words of the page'), { pts: st.pts });
const lit = async () => {
  const out = [];
  for (const [p, l] of reader.ink.marks) for (const st of l) if (st.t) out.push([st.t, await wordAt(p, st)]);
  return out;
};
const pens = () => [...reader.ink.marks].flatMap(([p, l]) => l.filter((st) => st.tool === 'pen').map((st) => [p, st.pts]));
const places = () => [reader.meta.notes.map((x) => [x.page, x.u, x.v]), reader.meta.bookmarks, reader.meta.flagNames, s.cardsOf(m.id).map((c) => c.page), s.rec(m.id).own.map((o) => [o.from, o.to])];

// ---------------------------------------------------------------- things on its pages
await open(9);
const p = reader.spreadPages().right || reader.spreadPages().left;
const t = await h.waitFor(() => reader.text.words(p), 8000, 'the words of the page');
const flat = t.str.replace(/\n/g, ' ');
const uq = [...flat.matchAll(/uq\d{4}/g)].map((x) => x[0]);
const word = uq[Math.floor(uq.length / 2)];
await pickUp(p, word);
await press('#picked [data-mark="yellow"]');
await h.sleep(400);
await pickUp(p, uq[2]);
await press('#picked [data-act="note"]');
await h.sleep(400);
await h.type('a note');
await h.key('Escape');
await h.sleep(300);
await s.addCard({ book: m.id, page: p, front: { t: 'Where?' }, back: { t: word }, v: 0.4, u: 0.5 });
s.addOwn(reader.meta, { title: 'My own part', from: p, to: p + 1 });
reader.setBookmark(reader.s, { name: 'here', color: 'red' });
reader.setTool('pen');
await h.sleep(200);
const [a, b] = [onPage(p, 0.03, 0.4), onPage(p, 0.08, 0.41)];
await h.drag(a.x, a.y, b.x, b.y, { steps: 12 });
await h.sleep(300);
reader.setTool('pen');
await h.sleep(900);
same('one word is highlighted, and one stroke drawn', [await lit(), pens().length], [[[word, word]], 1]);

// ---------------------------------------------------------------- its record two settings on, its file one
const damaged = async (choice, how) => {
  const before = await keep();
  const was = reader.meta.pages;
  await set(choice);
  const there = [places(), pens(), await lit()];
  const pages = reader.meta.pages;
  await shut();
  await h.sleep(300);
  await lib('readwrite', (x) => x.put(before));
  if (reader.mended) reader.mended.clear(); // (it is tried once in a sitting)
  h.log(`${how}: ${was} pages before, ${pages} pages now`);
  return { there, was, pages };
};
const now = async () => [places(), pens(), await lit()];
let d = await damaged({ style: 'novel', size: 4, lead: 3 }, 'larger');
h.check('its file has other pages than its record says', d.was !== d.pages, [d.was, d.pages]);
await open();
same('opened, it is as its record says, and nothing on its pages has moved', await now(), d.there);
same('what is highlighted is the word', await lit(), [[word, word]]);
await h.snap('mended', { scale: 0.6 });

// … and with as many pages in both settings
await set({ style: 'classic' });
const styles = ['novel', 'modern', 'study'];
let like = null;
for (const style of styles) {
  const before = reader.meta.pages;
  d = await damaged({ style }, style);
  await open();
  same(`${style}: nothing has moved`, await now(), d.there);
  same(`${style}: the word is highlighted`, (await lit())[0], [word, word]);
  if (before === d.pages) like = style;
  await set({ style: 'classic' });
}
h.check('one of them has as many pages as before', !!like, like);
h.check('on the disk record and file agree', (await stored('folio-library', 'books')).find((x) => x.id === m.id).size === (await keep()).blob.size);

// ---------------------------------------------------------------- not opened, but set once more in another way
d = await damaged({ style: 'novel', size: 4, lead: 3 }, 'larger once more');
await app.resetText(m.id, { style: 'modern', size: 2 });
await open();
same('set in a third way from the shelf: the word is highlighted', await lit(), [[word, word]]);
h.check('and the note and the card are with their words', (await textOf(reader.meta.notes[0].page)).includes(uq[2]) && (await textOf(s.cardsOf(m.id)[0].page)).includes(word), [reader.meta.notes[0].page, s.cardsOf(m.id)[0].page]);
