// timeout 150
// WebKit's storage process ends while a book is being added: a text while Folio sets it, a PDF while its cover is drawn. What
// had been made of it by then was lost with that process, and the book was not taken. Its PDF, its source and its cover are
// kept as bytes now until they are stored (js/store.js: addBook).
const s = app.study;
await h.waitFor(() => s.loaded, 5000, 'the records');
const store = await import('/js/store.js');
const { importFiles } = await import('/js/library.js');
const within = (label, p, ms = 15000) => Promise.race([p.then((v) => ({ v }), (e) => ({ error: `${e.name}: ${e.message}` })), h.sleep(ms).then(() => ({ error: `${label} hangs` }))]);
const text = (n, chapters) => Array.from({ length: chapters }, (_, c) => `CHAPTER ${c + 1}\n\n` + Array.from({ length: 14 }, (_, i) => `Text ${n}, chapter ${c + 1}, paragraph ${i + 1}: the tide came in over the flats and the keeper wrote down what he had seen of it, as he did on every evening of that year.`).join('\n\n')).join('\n\n');
const bytes = (...a) => new TextEncoder().encode(text(...a)).buffer;
// (one of each beforehand: that the typesetter and PDF.js are only just being loaded is not what this is about)
await book('fixture-book.txt');
await read('fixture-outline.pdf', 4);
await shut();
const [item] = await h.native('fileItems', { paths: [h.fixturePath('fixture-plain.pdf')] });
const files = [
  ['at its start', 'lost-1.txt', bytes(1, 40)],
  ['while it is set', 'lost-2.txt', bytes(2, 200)],
  ['when it is stored', 'lost-3.txt', bytes(3, 40)],
  ['when it is stored', 'fixture-plain.pdf', await (await fetch(`folio://app/__native/open/${item.token}`)).arrayBuffer()],
];
const begin = IDBDatabase.prototype.transaction;
for (const [when, name, buf] of files) {
  // (a file that was already read when the process ended: one that was not is lost itself, like all the page holds)
  const file = { name, type: '', size: buf.byteLength, lastModified: 0, arrayBuffer: async () => buf };
  let lost = null;
  let calls = 0;
  const lose = () => lost || (lost = h.native('loseStorage'));
  // (first once for the file, then as it is being set)
  const step = () => ({ 0: when === 'at its start', 1: when === 'while it is set' })[calls++] && lose();
  if (when === 'when it is stored')
    IDBDatabase.prototype.transaction = function (stores, ...a) {
      if (lost || ![].concat(stores).includes('files')) return begin.call(this, stores, ...a);
      lose();
      throw new DOMException('the connection is closing', 'InvalidStateError');
    };
  const r = await within('adding it', importFiles([file], app.metas, step), 30000);
  IDBDatabase.prototype.transaction = begin;
  const ended = lost && !!(await lost);
  const says = `${name}, the process gone ${when}`;
  h.check(`${says}: it is added`, ended && r.v && r.v.added.length === 1 && !r.v.failed.length, [r.error, r.v && r.v.failed, ended, calls]);
  if (!r.v || !r.v.added.length) continue;
  const m = r.v.added[0];
  const kept = await within('reading it', store.getMade(m.id));
  const cover = await within('its cover', store.getCover(m.id));
  const sizes = kept.v ? [(await kept.v.blob.arrayBuffer()).byteLength, kept.v.src ? (await kept.v.src.arrayBuffer()).byteLength : null] : null;
  h.check(`${says}: and it is whole`, sizes && sizes[0] === m.size && sizes[1] === (/txt$/.test(name) ? buf.byteLength : null) && cover.v && (await createImageBitmap(cover.v)).width > 100, [kept.error, sizes, m.size, buf.byteLength, cover.error]);
}
// (they went past the page, which only knows them from the next start on)
const all = await store.listBooks();
same('and the library goes on', all.map((x) => x.fileName).sort(), ['fixture-book.txt', 'fixture-outline.pdf', 'fixture-plain.pdf', 'lost-1.txt', 'lost-2.txt', 'lost-3.txt']);
