// timeout 90
// A backup of books with difficult titles: one so long that it is cut inside a character that takes two, one with half of such a
// character in it (some PDFs have that). Brought back into an empty library, all of it is there.
const s = app.study;
await h.waitFor(() => s.loaded, 5000, 'the records');
const long = await book('fixture-outline.pdf');
const broken = await book('article.pdf');
const text = await book('lecture-notes.md');
const live = (m) => app.metas.find((x) => x.id === m.id);
const titles = [`${'A very long title '.repeat(7).slice(0, 109)}\u{1F600} and on`, 'Half of one \ud83d in the middle', `${'Notes with a long title '.repeat(6).slice(0, 109)}\u{1F4D8}`];
for (const [i, m] of [long, broken, text].entries()) {
  live(m).title = titles[i];
  live(m).author = '';
  app.updateMeta(live(m));
}
await s.addCard({ book: long.id, page: 5, front: { t: 'Question' }, back: { t: 'Answer' } });
await h.sleep(600);
let out = null;
app.giveFile = async (file) => ((out = file), true);
await app.backUp();
h.log('said', words('#toast'));
same('the backup says that it has all three', words('#toast'), '3 books saved');
const bytes = await out.arrayBuffer();
// a backup made by the first Folio, which left the half of a character in the names library.json tells of
const { openBackup } = await import('/js/backup.js');
const { zip } = await import('/js/zip.js');
const back = await openBackup(new File([bytes], 'Folio.zip', { type: 'application/zip' }));
const old = JSON.parse(await back.parts.get('library.json').text());
const halved = titles[0].slice(0, 110);
old.books.find((b) => b.id === long.id).file = `PDFs/${halved}.pdf`;
const parts = [...back.parts].filter(([n]) => n !== 'library.json').map(([name, blob]) => ({ name: name.includes('A very long title') ? `PDFs/${halved}.pdf` : name, blob }));
const older = await zip([{ name: 'library.json', blob: new Blob([JSON.stringify(old)]) }, ...parts]);
for (const m of [...app.metas]) await app.removeBook(m);
await h.waitFor(() => !app.metas.length, 8000, 'an empty library');
await h.sleep(500);
localStorage.setItem('test.halves', JSON.stringify(titles));
addEventListener('pagehide', () => localStorage.setItem('test.told', sessionStorage.getItem('folio.told')));
await h.native('reload', { byPage: true });
app.bringBack(new File([older], 'Folio.zip', { type: 'application/zip' }));
await new Promise((ok) => (window.__held = ok)); // (the page is loaded anew: the settings came along)
