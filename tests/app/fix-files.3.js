// timeout 60
// Started once more: all of it is on the disk.
const cardOf = (t) => [...app.study.cards.values()].find((c) => c.front.t === t);
await h.waitFor(() => app.study.loaded, 5000, 'the records');
const has = async (t) => {
  const out = [];
  for (const s of ['f', 'b']) {
    const p = await app.study.pic(cardOf(t).id, s);
    out.push(p ? await createImageBitmap(p.blob).then((b) => b.width > 0, () => 'unreadable') : null);
  }
  return out;
};
same('the pictures are where they were put', [await has('moved'), await has('both')], [[null, true], [true, true]]);
const t = await read('fixture-book.txt', 4);
same('the text and its file agree', reader.doc.numPages, t.pages);
