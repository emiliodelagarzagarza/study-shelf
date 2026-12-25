// timeout 120
// The next day: a card's picture changes sides, and back, and once more; a text is set anew twice; a kept page is looked at.
const told = [];
const toast = ui.toast.bind(ui);
ui.toast = (...a) => (told.push(String(a[0])), toast(...a));
await read('fixture-outline.pdf', 12);
const cardOf = (t) => [...app.study.cards.values()].find((c) => c.front.t === t);
const sizes = async (t) => {
  const out = [];
  for (const s of ['f', 'b']) {
    const p = await app.study.pic(cardOf(t).id, s);
    out.push(p ? await createImageBitmap(p.blob).then((b) => b.width, () => 'unreadable') : null);
  }
  return out;
};
const [w] = await sizes('moved');
const [w1, w2] = await sizes('both');
h.log('widths', w, w1, w2);
const move = async (t, to) => {
  ui.openCard(cardOf(t));
  await h.waitFor(() => $$('#card-pop img').length, 5000, 'its picture');
  await h.sleep(200);
  await press($$('#card-pop [data-act="to"]').find((x) => shown(x) && x.dataset.to === to && x.getAttribute('aria-checked') === 'false'));
  await h.sleep(150);
  await press('#card-pop [data-act="done"]');
  await h.sleep(500);
};
await move('moved', 'b');
same('moved to the answer, it is there', await sizes('moved'), [null, w]);
await move('moved', 'f');
same('moved back, it is there again', await sizes('moved'), [w, null]);
await move('moved', 'b');
await move('both', 'b');
same('two pictures have changed places', await sizes('both'), [w2, w1]);
await move('both', 'b');
same('… and are back', await sizes('both'), [w1, w2]);
same('nothing went wrong on the way', told.filter((t) => /Could not/.test(t)), []);
ui.openReview({ kind: 'cards', book: reader.meta.id, drill: true });
const drawn = [];
for (let i = 0; i < 2; i++) {
  await h.waitFor(() => ui.review.ready, 4000, 'a card');
  await h.key(' ');
  await h.sleep(300);
  drawn.push($$('.rv-pic').map((x) => x.naturalWidth > 0).join());
  await h.key('3');
  await h.sleep(200);
}
same('the review shows them', drawn.sort(), ['true', 'true,true']);
await h.key('Escape');
await shut();

// a text, set anew twice in one sitting
const t = await read('fixture-book.txt', 4);
for (const size of [4, 2, 4]) {
  const before = reader.meta.pages;
  await app.resetText(t.id, { ...t.text.choice, style: t.text.style, size, lead: 3 });
  await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && reader.meta.pages !== before, 20000, `the book, set in size ${size}`).catch((e) => h.log(e.message));
  await still();
  const { doc } = reader;
  h.check(`set in size ${size}, the book and its file agree`, reader.meta.pages !== before && doc && doc.numPages === reader.meta.pages, `${before} → ${reader.meta.pages}, the file has ${doc && doc.numPages}`);
}
const kept = await (await import('/js/store.js')).getMade(t.id);
h.check('what it was made from is still there', (await kept.src.text()).length > 1000);
same('and nothing was refused', told.filter((x) => /Could not|missing|went wrong/i.test(x)), []);
await shut();

const store = await import('/js/pagestore.js');
for (const go of ['a kept page is read the next day', '… and once more']) {
  const got = await store.get('scan', 7, 400, '');
  same(go, got && (await createImageBitmap(got.blob).then((b) => [b.width, b.height], (e) => e.name)), [300, 400]);
  await h.sleep(300);
}
