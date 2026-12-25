// timeout 120
// A backup of a large library takes a while. Meanwhile a card's picture changes sides, a card is thrown away, a book is removed:
// the backup comes out all the same, and it holds what there is then, every picture with its card.
const { openBackup } = await import('/js/backup.js');
await book('labels.pdf');
await book('scan.pdf');
await book('article.pdf');
const m = await read('fixture-outline.pdf', 12);
const made = [];
for (let i = 0; i < 4; i++) {
  const pic = await reader.snipPicture(12 + (i % 2), [0.05, 0.05 + i * 0.02, 0.95, 0.75 + i * 0.03]);
  made.push(await app.study.addCard({ book: m.id, page: 12, box: [0.1, 0.1, 0.9, 0.5], front: { t: `Question ${i}` }, back: { t: 'A' }, pics: { f: pic, b: null } }));
}
await shut();
await h.sleep(600);
const toasts = [];
const toast0 = ui.toast.bind(ui);
let slow = 0;
// (every file of the backup takes a tenth of a second here, as large PDFs would: zip() waits for what step() gives back)
ui.toast = (...a) => {
  if (a[2] == null) return toasts.push(String(a[0])), toast0(...a);
  slow++;
  toast0(...a);
  return h.sleep(100);
};
let out = null;
app.giveFile = async (file) => ((out = file), true);
const once = async (name, wait, meanwhile) => {
  toasts.length = 0;
  out = null;
  slow = 0;
  const run = app.backUp();
  await h.sleep(wait);
  await meanwhile();
  await run;
  const back = out && (await openBackup(out));
  const study = back && JSON.parse(await back.parts.get('study.json').text());
  const cards = study ? study.cards : [];
  // (each side that says it has a picture: is there one in the file for it, and can it be drawn?)
  const pics = [];
  for (const c of cards)
    for (const [side, k] of [['front', 'f'], ['back', 'b']]) {
      if (!c[side].pic) continue;
      const p = study.pics.find((x) => x.id === `${c.id}:${k}`);
      const blob = p && back.parts.get(p.file);
      pics.push(!!blob && (await createImageBitmap(new Blob([await blob.arrayBuffer()], { type: p.type })).then((x) => x.width > 0, () => false)));
    }
  h.log(`${name}: ${JSON.stringify(toasts)}, ${slow} steps, books ${back && back.lib.books.length}, cards ${cards.length}, pictures ${pics.join()}`);
  h.check(`${name}: it comes out`, !!back && toasts.length === 1 && /saved$/.test(toasts[0]), toasts);
  return { books: back ? back.lib.books.length : 0, cards: cards.length, pics };
};
const swap = async (c) => {
  // (as the composer does it: ui-cards.js, cardKeep)
  const live = app.study.card(c.id);
  const side = live.front.pic ? 'f' : 'b';
  const other = side === 'f' ? 'b' : 'f';
  const pic = await app.study.pic(c.id, side);
  await app.study.saveCard({ ...live, front: { t: live.back.t, pic: other === 'f' }, back: { t: live.front.t, pic: other === 'b' } }, { [side]: null, [other]: pic });
};
same('nothing done meanwhile', await once('nothing', 0, async () => {}), { books: 4, cards: 4, pics: [true, true, true, true] });
for (const wait of [60, 180, 400]) same(`a picture moved after ${wait} ms`, await once(`moved after ${wait}`, wait, () => swap(made[0])), { books: 4, cards: 4, pics: [true, true, true, true] });
same('a card thrown away', await once('thrown away', 140, () => app.study.dropCard(made.pop().id)), { books: 4, cards: 3, pics: [true, true, true] });
const gone = app.metas.find((x) => x.fileName === 'scan.pdf');
const less = await once('a book removed', 140, () => app.removeBook(gone));
h.check('a book removed: the others are in it, with the cards', less.books >= 3 && less.cards === 3 && less.pics.join() === 'true,true,true', less);
