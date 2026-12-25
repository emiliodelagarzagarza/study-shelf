// … the shelf; then the name of a section on it, and the page loaded anew (View, Reload).
same('the shelf’s name', app.shelves.map((s) => s.name), ['Shelf one']);
ui.openShelfPanel({ shelfId: app.shelves[0].id, label: app.shelves[0].name });
const f = await h.waitFor(() => $$('[data-sec]').find(shown), 5000, 'the section’s name');
await press(f);
await h.key('a', { meta: true });
await h.type('Section one');
h.check('it stands in its field', document.activeElement === f && f.value === 'Section one', f.value);
await h.native('reload');
await new Promise((ok) => (window.__held = ok)); // (the page goes down here)
