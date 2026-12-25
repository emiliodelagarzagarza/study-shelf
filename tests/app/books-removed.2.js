// timeout 60
// The next start.
await h.waitFor(() => app.metas.length === 2, 10000, 'the library');
const a = app.metas.find((x) => x.fileName === 'fixture-outline.pdf');
same('the note is there at the next start', (a.notes || []).map((x) => x.t), ['written after the other one was thrown away']);
same('and the bookmark', (a.bookmarks || []).length, 1);
const made = (await stored('folio-library', 'files')).find((x) => x && x.map && x.map.lines);
same('and the text has as many pages as its file', app.metas.find((x) => x.fileName === 'fixture-book.txt').pages, made.map.lines.length);
