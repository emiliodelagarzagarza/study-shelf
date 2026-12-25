// timeout 150
// Keys held down: each does its one thing and no more. And a book that was asked for and is not wanted any more stays shut.
const m = await book('fixture-outline.pdf');
await h.waitFor(() => app.study.loaded, 5000, 'the records');
for (let i = 1; i <= 4; i++) await app.study.addCard({ book: m.id, page: i + 2, front: { t: `Question ${i}` }, back: { t: `Answer ${i}` } });
later(1);
window.dispatchEvent(new Event('focus'));
await h.sleep(300);
/** A key held down, as the keyboard sends it: once, then again and again with `repeat`, to whatever has the focus just then. */
const hold = async (key, times = 12) => {
  for (let i = 0; i <= times; i++) {
    (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key, repeat: i > 0, bubbles: true, cancelable: true }));
    await h.sleep(i ? 35 : 60);
  }
  await h.sleep(250);
};
/** How often what() changes while do() goes on. */
const changes = async (what, act) => {
  let n = 0;
  let was = what();
  const eye = setInterval(() => what() !== was && ((was = what()), n++), 5);
  await act();
  clearInterval(eye);
  return n;
};
same('S held on the shelf opens the Study panel, once', [await changes(() => ui.panelMode, () => hold('s')), ui.panelMode], [1, 'study']);
ui.closePanel();
await h.sleep(300);

// ---- the review
ui.openReview({ kind: 'cards' });
await h.waitFor(() => ui.review && ui.review.ready, 4000, 'the first card');
const first = ui.review.at;
await hold(' ');
h.check('Space held shows the answer and grades nothing', ui.review.at === first && ui.review.shown);
await hold('3');
h.check('3 held grades one card', app.study.card(first).log.length === 1 && ui.review.done === 1 && !ui.review.shown, `${ui.review.done} done`);
await h.key(' ');
await press('[data-act="rv-edit"]');
await h.waitFor(() => document.activeElement === $('#rv-front'), 3000, 'the field');
same('the cursor of an edit stands behind what is there', [$('#rv-front').selectionStart, $('#rv-front').value.length], ['Question 1'.length, 'Question 1'.length]);
await hold('Escape');
h.check('Esc held leaves the edit and not the review', ui.reviewing && !ui.review.edit);
await hold('Escape');
h.check('… and held once more the review', !ui.reviewing);

// ---- in a book
await read('fixture-outline.pdf', 6);
same('X held begins one snip', [await changes(() => reader.snipping, () => hold('x')), reader.snipping], [1, true]);
await hold('Escape');
h.check('Esc held ends the snip and leaves the book open', !reader.snipping && reader.isOpen && reader.phase === 'reading', reader.phase);
await pickUp(6, 'The').catch(() => pickUp(7, 'The'));
await press('#picked [data-act="card"]');
await h.waitFor(() => document.activeElement && document.activeElement.id === 'cd-front', 3000, 'the composer');
await h.type('Kept?');
await hold('Escape');
h.check('Esc held shuts the composer, keeps the card and leaves the book open', !shown('#card-pop') && reader.isOpen && reader.phase === 'reading' && [...app.study.cards.values()].some((c) => c.front.t === 'Kept?'), reader.phase);
await shut();

// ---- a tap in the snip mode takes the whole page; the second click of a double one does not shut the composer
await read('fixture-outline.pdf', 6);
await h.key('x');
await h.waitFor(() => reader.snipping, 3000, 'the snip mode');
const p = onPage(6, 0.5, 0.4);
await h.click(p.x, p.y);
await h.click(p.x, p.y, { clickCount: 2 });
await h.sleep(600);
h.check('a double click in the snip mode: the composer is open, with the page', shown('#card-pop') && !!ui.cardOpen && !!(ui.cardOpen.f.pic || ui.cardOpen.b.pic));
await h.key('Escape');
await h.sleep(300);
await shut();

// ---- a part to read is pressed, and Space before its book has come to the front
const other = await book('fixture-plain.pdf');
for (const f of ['slides.pdf', 'pset.pdf']) await book(f);
app.selectBook(app.metas.find((x) => x.fileName === 'pset.pdf').id);
await h.sleep(1200);
app.openBookById(m.id, 9);
await h.sleep(200);
await h.key(' ');
await h.waitFor(() => reader.isOpen && reader.phase === 'reading', 15000, 'a book to open');
await still();
same('Space while it comes opens that book, at that part', [reader.meta.fileName, Object.values(reader.spreadPages()).includes(9)], ['fixture-outline.pdf', true]);
await shut();

// ---- another book is chosen while the first one is still on its way to the front
app.selectBook(m.id);
await h.sleep(900);
app.openBookById(other.id);
app.selectBook(m.id);
await h.sleep(1500);
h.check('the book that was asked for first does not open by itself later', !reader.isOpen, reader.meta && reader.meta.fileName);
app.selectBook(other.id);
await h.sleep(1500);
h.check('… nor when it comes to the front', !reader.isOpen, reader.meta && reader.meta.fileName);

// ---- another book is asked for while one lies open, with and without a page
await read('fixture-outline.pdf', 6);
for (const [name, file, page] of [['a part of another book', 'fixture-plain.pdf', 7], ['another book', 'pset.pdf', undefined]]) {
  app.openBookById(app.metas.find((x) => x.fileName === file).id, page);
  await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && reader.meta.fileName === file, 15000, `${file} to open`).catch(() => {});
  h.check(`with a book open, ${name} opens in its place`, reader.isOpen && reader.meta.fileName === file, reader.meta && reader.meta.fileName);
  await still();
  if (page) h.check('… at that part', Object.values(reader.spreadPages()).includes(page), reader.spreadPages());
}

// ---- the shelf is still on its way, and Enter is pressed: the book it is going to opens, not one it passes
const onShelf = async (name, go) => {
  if (reader.isOpen) await shut();
  await h.waitFor(() => !app.shelf.gliding && Math.abs(app.shelf.p - app.shelf.pTarget) < 0.001, 5000, 'the shelf to rest');
  await h.sleep(300);
  const want = await go();
  await h.key('Enter');
  await h.waitFor(() => reader.isOpen && reader.phase === 'reading', 12000, 'a book').catch(() => {});
  h.check(name, reader.isOpen && reader.meta.id === want, [reader.isOpen && reader.meta.fileName, app.metas.find((x) => x.id === want).fileName]);
  await still();
};
const row = () => app.shelf.entries.map((e) => e.meta.id);
app.shelf.select(0);
await h.sleep(1500);
await onShelf('an arrow and Enter at once: the next book', async () => (await h.key('ArrowRight'), row()[1]));
await onShelf('an arrow, and Enter while it moves: the one after', async () => (await h.key('ArrowRight'), await h.sleep(90), row()[2]));
await onShelf('three arrows and Enter', async () => {
  for (const d of ['ArrowLeft', 'ArrowLeft', 'ArrowRight']) await h.key(d), await h.sleep(170);
  return row()[1];
});
await onShelf('a book picked in the list, far from the one in front', async () => (app.selectBook(row()[row().length - 1]), await h.sleep(100), row()[row().length - 1]));
