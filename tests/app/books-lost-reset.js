// timeout 120
// WebKit's storage process ends while a text is being set in another type: the text is set all the same. And a file that was
// lost with it is refused when it is to be kept, with the library free again at once: before, nothing could be read or
// written any more until the app was started again.
// (The process is ended while the typesetter works, when nothing is being read. Ended in the very moment in which a record
// with a file in it is handed over, WebKit ends the page as well; the app loads it anew then.)
const s = app.study;
await h.waitFor(() => s.loaded, 5000, 'the records');
const store = await import('/js/store.js');
const other = await book('fixture-outline.pdf');
const m = await read('fixture-book.txt', 4);
const live = () => app.metas.find((x) => x.id === m.id);
await s.addCard({ book: m.id, page: 5, front: { t: 'Where?' }, back: { t: 'Here' } });
// (what is drawn goes along with the words it stands at: for that the file as it was is read once more when the new one is made)
reader.ink.marks.set(5, [{ tool: 'pen', c: [17, 34, 51], a: 0.96, w: 0.003, tip: 'round', pts: [0.2, 0.2, 0.3, 0.3, 0.4, 0.4], wf: [1, 1, 1] }]);
reader.ink.save(5);
await h.sleep(400);
const within = (label, p, ms = 12000) => Promise.race([p.then((v) => ({ v }), (e) => ({ error: `${e.name}: ${e.message}` })), h.sleep(ms).then(() => ({ error: `${label} hangs` }))]);
const srcSize = (await store.getMade(m.id)).src.size;
/** What is wrong with the book as it is kept, and with the library. */
const wrong = async () => {
  const out = [];
  const kept = await within('reading it', store.getMade(m.id));
  if (!kept.v) return [kept.error || 'no file'];
  const stored = (await store.listBooks()).find((x) => x.id === m.id);
  const src = await within('its source', kept.v.src.arrayBuffer());
  const pdf = await within('its PDF', kept.v.blob.arrayBuffer());
  if (kept.v.map.lines.length !== stored.pages || stored.pages !== live().pages) out.push(`the file has ${kept.v.map.lines.length} pages, its record ${stored.pages}, the open book ${live().pages}`);
  if (!src.v || src.v.byteLength !== srcSize) out.push(`its source: ${src.error || src.v.byteLength}`);
  if (!pdf.v || pdf.v.byteLength !== stored.size) out.push(`its PDF: ${pdf.error || pdf.v.byteLength}`);
  const wrote = await within('writing', store.putBook({ ...app.metas.find((x) => x.id === other.id) }));
  if (wrote.error) out.push(`writing: ${wrote.error}`);
  const drawn = await within('its marks', store.getMarks(m.id));
  if (!drawn.v || [...drawn.v.values()].flat().length !== 1) out.push(`what was drawn: ${drawn.error || JSON.stringify([...drawn.v.keys()])}`);
  return out;
};
const large = { size: 4, lead: 3 };
const small = { size: 1, lead: 1 };
for (const [part, type] of [[-1, large], [0, small], [0.4, large], [0.8, small]]) {
  const before = live().pages;
  let lost = null;
  const t = performance.now();
  const setting = app.resetText(m.id, { ...live().text.choice, style: live().text.style, ...type }, (x) => {
    if (!lost && x >= part) lost = h.native('loseStorage').then(() => x);
  });
  if (part < 0) lost = h.native('loseStorage').then(() => 0); // (while what it was made from is being read)
  const r = await within('setting it', setting);
  const at = lost ? `${Math.round((await lost) * 100)} % of it` : 'nothing';
  h.check(`the storage process ends ${part < 0 ? 'at once' : `when ${part * 100} % is set`}: it is set all the same`, lost && !r.error && live().pages !== before, `${r.error || 'set'}, lost after ${at}, ${before} → ${live().pages} pages, ${Math.round(performance.now() - t)} ms`);
  await h.sleep(300);
  same('and it is whole, and the library goes on', await wrong(), []);
}
await h.waitFor(() => reader.isOpen && reader.phase === 'reading', 15000, 'the book to lie open');

const kept = await store.getMade(m.id);
const dead = { blob: new Blob([await kept.blob.arrayBuffer()]), src: new Blob([await kept.src.arrayBuffer()]), srcName: kept.srcName, map: kept.map };
await h.native('loseStorage');
await h.sleep(600);
h.check('the files in hand are lost', (await within('reading', dead.blob.arrayBuffer())).error, 'they can still be read');
const t = performance.now();
const r = await within('keeping lost files', store.resetBook({ ...live(), title: 'Half of it' }, () => dead), 30000);
h.log(`refused after ${Math.round(performance.now() - t)} ms: ${r.error}`);
h.check('files that are lost are refused', r.error && !/hangs/.test(r.error), r.error);
same('the book is as it was, and the library goes on', await wrong(), []);
same('with nothing half kept', (await store.listBooks()).find((x) => x.id === m.id).title, live().title);
same('the card is there', [...s.cards.values()].map((c) => [c.book === m.id, c.front.t]), [[true, 'Where?']]);
