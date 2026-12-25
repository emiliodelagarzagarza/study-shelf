// … and here it is, and what there was to say was not lost with the page.
const titles = JSON.parse(localStorage.getItem('test.halves'));
await h.waitFor(() => app.study.loaded, 5000, 'the records');
same('all three books are back', app.metas.map((m) => m.title).sort(), [...titles].sort());
same('and the card', [...app.study.cards.values()].map((c) => [c.front.t, app.metas.some((m) => m.id === c.book)]), [['Question', true]]);
same('what was to be said was kept for after the page came again', JSON.parse(localStorage.getItem('test.told')), ['3 added', 3000]);
sessionStorage.setItem('folio.told', JSON.stringify(['2 added, missing: A book', 9000]));
app.sayTold();
await h.sleep(200);
same('it is said', [words('#toast'), sessionStorage.getItem('folio.told')], ['2 added, missing: A book', null]);
for (const m of app.metas) {
  await read(m.fileName);
  h.check(`${m.fileName} opens`, reader.isOpen && reader.doc.numPages > 0);
  await shut();
}
