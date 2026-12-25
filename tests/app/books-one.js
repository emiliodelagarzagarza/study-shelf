// timeout 100
// A book is one record in the app for as long as it runs, whatever comes in meanwhile. Its details stand open while another
// file is added; the title it is given then, and the note and the bookmark made in it afterwards, are still there once its
// shelf is renamed (which saves the shelf's books as the list has them).
const a = await book('fixture-outline.pdf');
await book('pset.pdf');
const row = () => app.metas.find((m) => m.id === a.id);
const kept = async () => (await stored('folio-library', 'books')).find((m) => m.id === a.id);
const shelf = app.createShelf('Term');
await app.setBookShelf(row(), shelf.id);
await h.sleep(300);
app.selectBook(a.id);
await h.sleep(600);
ui.openDetails(app.currentMeta());
await h.waitFor(() => ui.panelMode === 'details' && $('#f-title'), 5000, 'the details');
const before = row();
await app.addFiles([new File([`# Something new\n\nA text of its own, ${Date.now()}.\n`], 'new.md', { type: 'text/markdown' })]);
await h.waitFor(() => !app.importing && app.metas.some((m) => m.fileName === 'new.md'), 30000, 'the other file');
await h.sleep(700);
h.check('the book in the list is the record it was', row() === before);
h.check('and the one on the shelf too', app.shelf.all.get(a.id).meta === before);
if (!shown('#f-title')) await press('#panel [data-tab="book"]');
await press('#f-title');
await h.key('a', { meta: true });
await h.type('My own title');
await h.key('Enter');
await h.sleep(500);
same('the new title is in the list', row().title, 'My own title');
await h.key('Escape');
await h.sleep(500);
app.openBookById(a.id, 7);
await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && reader.doc, 25000, 'the book');
await still();
const n = reader.addNote(7, 0.5, 0.4);
n.t = 'Ask about the second case';
reader.saveNotes();
reader.toggleBookmark();
await h.sleep(300);
await shut();
await h.sleep(600);
app.renameShelf(shelf.id, 'Autumn term');
await h.sleep(600);
const got = await kept();
same('after its shelf was renamed: the title', got.title, 'My own title');
same('the note', (got.notes || []).map((x) => x.t), ['Ask about the second case']);
same('the bookmark', (got.bookmarks || []).length, 1);
same('and the shelf’s new name', got.shelfName, 'Autumn term');

// the same while a book lies open and a file comes in over it
await read('fixture-outline.pdf', 9);
await app.addFiles([new File(['# Another one\n\nWords.\n'], 'other.md', { type: 'text/markdown' })]);
await h.waitFor(() => !app.importing && app.metas.some((m) => m.fileName === 'other.md'), 30000, 'one more file');
h.check('the open book is the one in the list', row() === reader.meta);
reader.addNote(9, 0.4, 0.4).t = 'And this';
reader.saveNotes();
await shut();
await h.sleep(600);
h.check('and it is when it has been shut', app.shelf.all.get(a.id).meta === row());
app.renameShelf(shelf.id, 'Spring term');
await h.sleep(600);
same('both notes are kept', ((await kept()).notes || []).map((x) => x.t), ['Ask about the second case', 'And this']);
