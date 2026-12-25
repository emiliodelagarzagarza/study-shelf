// timeout 80
// A save panel that is shut without saving: nothing says that anything was saved, or is still being made.
const m = await read('fixture-outline.pdf', 3);
const asked = [];
const give = app.giveFile.bind(app);
app.giveFile = async (file) => {
  asked.push(file.name);
  await h.sleep(300);
  return false;
};
const quiet = async (what) => {
  await h.waitFor(() => !shown('#toast'), 3000, `${what}: the toast to go`).catch(() => {});
  h.check(`${what} not saved: nothing is left on the screen`, !shown('#toast'), words('#toast'));
};
await app.exportBook(m);
await quiet('a book with its marks');
await app.backUp();
await quiet('a backup');
ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length, 5000, 'the list');
ui.studyPagesPdf(m, app.study.rows(m)[0]);
const save = () => $$('#toast button').find((b) => /save/i.test(b.textContent));
await h.waitFor(() => !!save(), 15000, 'the offer to save');
h.check('a chapter’s pages: on the clipboard, and to be saved', /copied as a PDF/.test(words('#toast')), words('#toast'));
await press(save());
await quiet('a chapter’s pages');
h.check('three files were on offer', asked.length === 3, asked);
// ---- and one that is saved
app.giveFile = give;
await app.exportBook(m);
h.check('saved: it says so', /^Exported/.test(words('#toast')), words('#toast'));
const files = await h.native('savedFiles');
h.check('and the file is there', files.length === 1 && files[0].endsWith('.pdf'), files);
