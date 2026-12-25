// A name that is still being typed is kept when something else takes the panel's place, and when the app is quit, closed or loaded
// anew. And a press on a sticky note's buttons leaves the cursor in the note.
const m = await read('fixture-outline.pdf', 12);
const n = reader.addNote(12, 0.3, 0.4);
reader.showNotes();
ui.openNote(n);
await h.waitFor(() => document.activeElement && document.activeElement.id === 'note-text', 3000, 'the cursor in the note');
await h.type('Why is ');
await press($$('#note-foot [data-color]').find((b) => !b.matches('[aria-checked="true"]')));
await h.type('the variance ');
await press('#note-foot [data-act="ask"]');
await h.type('finite?');
same('typing goes on in the note after its buttons were pressed', [n.t, reader.meta.notes.length], ['Why is the variance finite?', 1]);
await h.key('Escape');
await h.sleep(300);
await shut();
const details = async () => {
  ui.openDetails(m);
  await h.sleep(500);
  await press('#panel [data-tab="book"]');
  await h.sleep(300);
};
const over = async (sel, text) => {
  const el = await h.waitFor(() => $$(sel).find(shown), 5000, sel);
  await press(el);
  await h.key('a', { meta: true });
  await h.type(text);
  h.check(`“${text}” stands in its field`, document.activeElement === el && el.value === text, el.value);
};
await details();
await over('#f-title', 'Title one');
ui.openSettings();
await h.sleep(400);
same('the settings take its place: the title is kept', [app.metas.find((x) => x.id === m.id).title, ui.panelMode], ['Title one', 'settings']);
ui.closePanel();
await details();
await over('#f-author', 'Author one');
await h.quit({ checks: h.checks }, 'terminate');
