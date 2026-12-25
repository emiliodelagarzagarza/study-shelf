// timeout 150
// Two fingers and the wheel of a mouse, as they really come: the fingers' own part, then what glides on after they have let go.
const cx = innerWidth / 2;
const cy = innerHeight / 2 + 40;
const at = () => reader.s;
/** Sixty events a second. The fingers speed up to `peak` points an event, let go, and it glides on, a little slower each time.
 *  `stop`: how much of the gliding there is before the next touch ends it. */
const flick = async ([x, y], peak, { stop = Infinity, px = cx } = {}) => {
  const calls = [h.wheel(px, cy, 0, 0, { phase: 'began' })];
  const send = async (d, o) => (calls.push(h.wheel(px, cy, Math.round(x * d), Math.round(y * d), o)), await h.sleep(16));
  for (const f of [0.1, 0.3, 0.6, 0.9, 1, 1]) await send(peak * f, { phase: 'changed' });
  calls.push(h.wheel(px, cy, 0, 0, { phase: 'ended' }));
  for (let v = peak, i = 0; v >= 1 && i < stop; v *= 0.94, i++) await send(v, { momentum: i ? 'changed' : 'began' });
  calls.push(h.wheel(px, cy, 0, 0, { momentum: 'ended' }));
  await Promise.all(calls);
};
const LEFT = [-1, 0];
const RIGHT = [1, 0];
const UP = [0, -1];
const DOWN = [0, 1];

// ---------------------------------------------------------------- on the shelf
await book('fixture-book.txt');
await book('fixture-plain.pdf');
await book('fixture-outline.pdf');
await h.sleep(1500);
const { shelf } = app;
const first = shelf.selected;
await flick(first ? LEFT : RIGHT, 40);
await h.sleep(1200);
h.check('on the shelf a flick goes along the books', shelf.selected !== first, `${first} → ${shelf.selected}`);
await flick(first ? RIGHT : LEFT, 60);
await h.sleep(1200);
const from = shelf.selected;
const way = from ? -1 : 1;
for (const n of [1, 2]) {
  await h.wheel(cx, cy, 0, way, { lines: true });
  await h.sleep(700);
  same(`a slow notch of a mouse's wheel goes one book on (${n})`, shelf.selected, from + way * n);
}

// ---------------------------------------------------------------- in a book
await read('fixture-outline.pdf', 20);
const turned = async (what, want, how, wait = 700) => {
  const s = at();
  await how();
  await h.sleep(wait);
  await still();
  same(`${what}: leaves turned`, at() - s, want);
};
await turned('a light flick', 1, () => flick(RIGHT, 14));
await turned('a lighter one, which is through only as it glides', 1, () => flick(RIGHT, 9));
await turned('and one back', -1, () => flick(LEFT, 9));
await turned('a brush of the trackpad', 0, () => flick(RIGHT, 2));
await turned('an ordinary flick', 1, () => flick(RIGHT, 35));
await turned('a very hard flick', 1, () => flick(RIGHT, 110));
await turned('a flick back', -1, () => flick(LEFT, 35));
await turned('a flick down', 1, () => flick(DOWN, 35));
await turned('a flick up', -1, () => flick(UP, 60));
await turned('two flicks, the second before the first has run out', 2, async () => {
  await flick(RIGHT, 35, { stop: 22 });
  await flick(RIGHT, 35);
});
await turned('fingers that go on and on without letting go', 1, async () => {
  await h.wheel(cx, cy, 0, 0, { phase: 'began' });
  for (let i = 0; i < 90; i++) await h.wheel(cx, cy, 12, 0, { phase: 'changed' }).then(() => h.sleep(12));
  await h.wheel(cx, cy, 0, 0, { phase: 'ended' });
});
await turned('fingers that go on and back again without letting go', 0, async () => {
  await h.wheel(cx, cy, 0, 0, { phase: 'began' });
  for (const [d, n] of [[15, 12], [-12, 110]]) for (let i = 0; i < n; i++) await h.wheel(cx, cy, d, 0, { phase: 'changed' }).then(() => h.sleep(12));
  await h.wheel(cx, cy, 0, 0, { phase: 'ended' });
});
await turned('the slowest notch of a wheel', 1, () => h.wheel(cx, cy, 0, 1, { lines: true }));
await turned('a notch back', -1, () => h.wheel(cx, cy, 0, -1, { lines: true }));
await turned('three notches, each after the leaf before has gone', 3, async () => {
  for (let i = 0; i < 3; i++) await h.wheel(cx, cy, 0, 1, { lines: true }).then(() => h.sleep(450));
});

// ---------------------------------------------------------------- while a note is being written
const px = innerWidth * 0.3; // (over the left page: the note stands beside the right one's)
const newNote = async () => {
  const n = reader.addNote(reader.spreadPages().right, 0.5, 0.5, '');
  ui.openNote(n);
  await h.sleep(300);
  h.check('(the pointer is over the page)', document.elementFromPoint(px, cy).id === 'stage' || document.elementFromPoint(px, cy).tagName === 'CANVAS', document.elementFromPoint(px, cy).outerHTML.slice(0, 80));
  return n;
};
const brush = async () => {
  await h.wheel(px, cy, 0, 0, { phase: 'began' });
  for (const d of [1, 4, 3]) await h.wheel(px, cy, d, -d, { phase: 'changed' }).then(() => h.sleep(16));
  await h.wheel(px, cy, 0, 0, { phase: 'ended' });
  await h.sleep(300);
};
const marked = () => (reader.meta.bookmarks || []).length;
{
  const [s, flags] = [at(), marked()];
  const n = await newNote();
  await h.type('Why ');
  await brush();
  await h.type('does it bend'); // (each of these letters is a key of the book, too)
  same('a brush of the trackpad leaves a note that is being written', [ui.noteOpen === n, n.t, at() - s, marked() - flags], [true, 'Why does it bend', 0, 0]);
  await flick(RIGHT, 35, { px });
  await h.sleep(700);
  await still();
  same('a flick puts it away, with all that is on it, and turns the leaf', [!!ui.noteOpen, reader.meta.notes.find((x) => x.id === n.id)?.t, at() - s], [false, 'Why does it bend', 1]);
}
{
  const going = flick(RIGHT, 110, { px });
  await h.sleep(300);
  await still();
  const n = await newNote();
  let ran = true;
  going.then(() => (ran = false));
  await h.sleep(0);
  const on = ran; // (it is still gliding on)
  await going;
  await h.sleep(300);
  h.check('a note opened while the last flick still glides on stays open', on && ui.noteOpen === n, `${on} ${!!ui.noteOpen}`);
  await h.type('Here');
  await h.key('Escape');
  same('… and is written on', n.t, 'Here');
}

// ---------------------------------------------------------------- near by, the page is moved and none turned
const s = at();
reader.toggleZoomAt(cx + 120, cy);
await h.waitFor(() => reader.zoomed, 4000, 'it to come near');
await h.sleep(900);
const pan = reader.panTarget.clone();
await flick(DOWN, 30);
await h.sleep(500);
h.check('near by, a flick moves the page and turns none', at() === s && reader.zoomed && reader.panTarget.distanceTo(pan) > 0.001, `${s} ${at()} ${reader.panTarget.distanceTo(pan)}`);
{
  const n = await newNote();
  await h.type('Up ');
  const was = reader.panTarget.clone();
  await brush();
  await h.type('close');
  same('a brush leaves the note there too, and the page where it is', [ui.noteOpen === n, n.t, reader.panTarget.distanceTo(was)], [true, 'Up close', 0]);
  await h.key('Escape');
}
