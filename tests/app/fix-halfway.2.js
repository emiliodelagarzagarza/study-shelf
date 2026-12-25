// … the author, typed while the app was quit; then a bookmark's name, and its window closed.
const m = app.metas[0];
same('the title and the author', [m.title, m.author], ['Title one', 'Author one']);
await read('fixture-outline.pdf', 12);
reader.setBookmark(reader.s, { name: 'before' });
ui.openBook('flags');
const f = await h.waitFor(() => $$('.flag.at input').find(shown), 5000, 'the bookmark’s name');
await press(f);
await h.key('a', { meta: true });
await h.type('Bookmark one');
h.check('it stands in its field', document.activeElement === f && f.value === 'Bookmark one', f.value);
await h.quit({ checks: h.checks }, 'close');
