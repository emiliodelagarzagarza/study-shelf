// timeout 120
// Two fingers and a mouse's wheel in the bookcase: a flick is a shelf, two flicks are two, and every notch is one, however
// slowly it comes. And what a list was pushed with turns no page of the book behind it once the list has gone.
const cx = innerWidth / 2;
const cy = innerHeight / 2 + 40;
const flick = async (d, peak, { stop = Infinity, px = cx, py = cy, then = null } = {}) => {
  const calls = [h.wheel(px, py, 0, 0, { phase: 'began' })];
  const send = async (v, o) => (calls.push(h.wheel(px, py, 0, Math.round(d * v), o)), await h.sleep(16));
  for (const f of [0.1, 0.3, 0.6, 0.9, 1, 1]) await send(peak * f, { phase: 'changed' });
  calls.push(h.wheel(px, py, 0, 0, { phase: 'ended' }));
  if (then) await then();
  for (let v = peak, i = 0; v >= 1 && i < stop; v *= 0.94, i++) await send(v, { momentum: i ? 'changed' : 'began' });
  if (stop === Infinity) calls.push(h.wheel(px, py, 0, 0, { momentum: 'ended' }));
  await Promise.all(calls);
};
const files = ['fixture-outline.pdf', 'fixture-plain.pdf', 'pset.pdf', 'slides.pdf', 'fixture-book.txt'];
for (const f of files) await book(f);
for (const [i, name] of ['Maths', 'Physics', 'Computing', 'Writing'].entries()) await app.setBookShelf(app.metas.find((m) => m.fileName === files[i]), app.createShelf(name).id);
app.setArrangement({ group: 'shelves' });
await h.sleep(1800);
const { shelf } = app;
h.check('(it is a bookcase)', shelf.mode === 'case' && shelf.rows.length >= 4, `${shelf.mode} ${shelf.rows.length}`);
const moved = async (what, want, how) => {
  shelf.goToRow(0);
  await h.sleep(900);
  await how();
  await h.sleep(700);
  same(`${what}: shelves`, shelf.r, want);
};
await moved('a flick', 1, () => flick(1, 35));
await moved('a light flick', 1, () => flick(1, 9));
await moved('a very hard flick', 1, () => flick(1, 110));
for (const [gap, stop] of [[450, 20], [800, 40]])
  await moved(`two flicks, ${gap} ms apart`, 2, async () => {
    const t = performance.now();
    await flick(1, 35, { stop });
    await h.sleep(Math.max(0, gap - (performance.now() - t)));
    await flick(1, 35);
  });
await moved('three of the slowest notches', 3, async () => {
  for (let i = 0; i < 3; i++) {
    await h.wheel(cx, cy, 0, 1, { lines: true });
    await h.sleep(450);
  }
});

// ---------------------------------------------------------------- a list over a book, pushed and shut
await read('fixture-outline.pdf', 14);
ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length, 4000, 'the chapters');
await h.sleep(400);
const p = $('#panel').getBoundingClientRect();
const [s, px, py] = [reader.s, p.left + p.width / 2, p.top + p.height / 2];
await flick(1, 35, { px, py, then: async () => (ui.closePanel(), await h.waitFor(() => !$('#panel').contains(document.elementFromPoint(px, py)), 4000, 'the list to go')) });
await h.sleep(800);
await still();
same('what glides on from a list that has gone turns no page', reader.s - s, 0);
await flick(1, 9, { px, py });
await h.sleep(800);
await still();
same('the next flick does, a light one too', reader.s - s, 1);
