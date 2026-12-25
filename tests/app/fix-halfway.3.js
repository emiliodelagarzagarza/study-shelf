// … the bookmark; then a shelf's name, and the app quit.
h.check('the bookmark’s name', JSON.stringify(app.metas[0]).includes('Bookmark one'), JSON.stringify([app.metas[0].bookmarks, app.metas[0].flags]));
const s = app.createShelf('MATH 101');
await app.setBookShelf(app.metas[0], s.id, 'before');
ui.openShelfPanel({ shelfId: s.id, label: s.name });
const f = await h.waitFor(() => $$('#f-shelf-name').find(shown), 5000, 'the shelf’s name');
await press(f);
await h.key('a', { meta: true });
await h.type('Shelf one');
h.check('it stands in its field', document.activeElement === f && f.value === 'Shelf one', f.value);
await h.quit({ checks: h.checks }, 'terminate');
