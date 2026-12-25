// timeout 90
// The small pictures in the list of a book's cards: drawn, at the size they are shown, and on dark pages light on dark.
const m = await read('fixture-outline.pdf', 12);
for (let i = 0; i < 6; i++) {
  const pic = await reader.snipPicture(1 + i, [0.1, 0.1, 0.9, 0.5]);
  await app.study.addCard({ book: m.id, page: 1 + i, box: [0.1, 0.1, 0.9, 0.5], front: { t: i % 3 === 2 ? '' : `Question ${i}` }, back: { t: 'A' }, pics: { f: pic } });
}
await h.sleep(400);
ui.openBook('cards');
const imgs = () => $$('.cd-thumb').filter(shown);
await h.waitFor(() => imgs().length >= 5 && imgs().every((i) => i.naturalWidth), 6000, 'the pictures');
const sizes = imgs().map((i) => [i.naturalWidth, i.naturalHeight, Math.round(i.getBoundingClientRect().width), Math.round(i.getBoundingClientRect().height)]);
h.log(sizes.map(([a, b, c, d]) => `${a}x${b} in ${c}x${d}`).join(', '));
h.check('each is unpacked at about the size it is shown', sizes.every(([a, b, c, d]) => a * b <= 16 * c * d), sizes);
h.check('and sharp: two points for each one shown, across or down', sizes.every(([a, b, c, d]) => a >= 1.9 * c || b >= 1.9 * d), sizes);
await h.snap('list', { scale: 1 });
for (const wait of [15, 40, 80]) {
  ui.openBook('contents');
  await h.sleep(500);
  $('#panel [data-tab="cards"]').click();
  await h.sleep(wait);
  $('#panel [data-tab="notes"]').click();
  await h.sleep(700);
  $('#panel [data-tab="cards"]').click();
  await h.sleep(700);
  h.check(`left after ${wait} ms and gone back to, all are there`, imgs().length >= 5 && imgs().every((i) => i.naturalWidth > 60), imgs().map((i) => i.naturalWidth));
}
