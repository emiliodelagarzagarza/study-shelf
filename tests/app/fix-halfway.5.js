// … the section; then a sticky note, half typed, and the page loaded anew.
same('the section’s name', app.metas[0].section, 'Section one');
await read('fixture-outline.pdf', 15);
const n = reader.addNote(15, 0.5, 0.5);
reader.showNotes();
ui.openNote(n);
await h.waitFor(() => document.activeElement && document.activeElement.id === 'note-text', 3000, 'the cursor in the note');
await h.type('Half a thought');
h.check('it stands in the note', n.t === 'Half a thought', n.t);
await h.native('reload');
await new Promise((ok) => (window.__held = ok));
