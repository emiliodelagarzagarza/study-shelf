// timeout 170
// A text is set in another type while someone opens it: whenever that is, the book that lies open is the one its record tells
// of, and what is written in it is found again. A highlight goes along with its words, and so it does when the type is
// changed several times over.
const long = `# A long text\n\n${Array.from({ length: 4000 }, (_, i) => `${i % 200 ? '' : `## Chapter ${i / 200 + 1}\n\n`}Paragraph ${i}: the heap keeps the smallest key at its root, and every parent is no larger than its children, so that the least of them is found at once.\n\n`).join('')}`;
await app.addFiles([new File([long], 'long.md', { type: 'text/markdown' })]);
await h.waitFor(() => !app.importing && app.metas.some((x) => x.fileName === 'long.md'), 60000, 'the text');
const { id } = app.metas.find((x) => x.fileName === 'long.md');
const row = () => app.metas.find((x) => x.id === id);
const { style } = row().text;
const store = await import('/js/store.js');
/** What is wrong with it: as it lies open, and as it is stored. */
const wrong = async () => {
  const out = [];
  if (reader.isOpen && reader.doc.numPages !== reader.meta.pages) out.push(`open: a file of ${reader.doc.numPages} pages, a record of ${reader.meta.pages}`);
  if (reader.isOpen && reader.meta !== row()) out.push('open: another record than the list has');
  const file = await store.getMade(id);
  const rec = (await store.listBooks()).find((x) => x.id === id);
  if (file.map.lines.length !== rec.pages || rec.pages !== row().pages) out.push(`stored: a map of ${file.map.lines.length} pages, a record of ${rec.pages}, the list says ${row().pages}`);
  if (file.blob.size !== rec.size) out.push(`stored: a file of ${file.blob.size} bytes, a record of ${rec.size}`);
  return out;
};
const words200 = 'Paragraph 200:';
const pageOf = async (what) => {
  await h.waitFor(() => reader.text.ready, 30000, 'its text');
  for (let n = 1; n <= reader.meta.pages; n++) if ((await textOf(n)).includes(what)) return n;
  return 0;
};
let sets = 0;
const { resetNow } = app;
app.resetNow = (...a) => (sets++, resetNow.apply(app, a));
let size = 2;
for (const d of [0, 150, 300, 400, 550, 900]) {
  sets = 0;
  size = size === 2 ? 5 : 2;
  const was = row().pages;
  const setting = app.resetText(id, { style, size });
  await h.sleep(d);
  app.openBookById(id);
  await setting;
  await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && reader.doc, 30000, 'the book');
  await still();
  await h.sleep(500);
  h.check(`opened ${d} ms after its type was changed: it has other pages`, row().pages !== was, `${was} → ${row().pages}`);
  same('and it is one book, open and stored', await wrong(), []);
  same('set once, and not over again', sets, 1);
  if (!d) {
    const page = await pageOf(words200);
    reader.goToPage(page);
    await h.sleep(900);
    await still();
    await pickUp(page, words200);
    await press('#picked [data-mark="yellow"]');
    const n = reader.addNote(page, 0.5, 0.4);
    n.t = 'Beside paragraph 200';
    reader.saveNotes();
    await h.sleep(1200);
  }
  await shut();
  await h.sleep(300);
}
await read('long.md');
const page = await pageOf(words200);
const marks = [...(await store.getMarks(id))].flatMap(([p, l]) => l.map((x) => [p, x.t]));
same('after all of it the highlight lies on the page of its words', marks.map(([p]) => p), [page]);
h.check('and is on those words', marks.length === 1 && (marks[0][1] || '').replace(/\s+/g, ' ').includes('Paragraph 200'), marks);
near('the note is beside them', reader.meta.notes[0].page, page, 1);
