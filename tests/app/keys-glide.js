// timeout 150
// What two fingers pushed glides on after they have let go. If it was the close view they moved, or a note stood open, it turns
// no leaf when that has been left meanwhile.
const cx = innerWidth / 2;
const cy = innerHeight / 2 + 40;
/** The fingers speed up to `peak`, let go, and it glides on; mid(i): done after i steps of that. */
const flick = async ([x, y], peak, { px = cx, mid = () => {} } = {}) => {
  const calls = [h.wheel(px, cy, 0, 0, { phase: 'began' })];
  const send = async (d, o) => (calls.push(h.wheel(px, cy, Math.round(x * d), Math.round(y * d), o)), await h.sleep(16));
  for (const f of [0.1, 0.3, 0.6, 0.9, 1, 1]) await send(peak * f, { phase: 'changed' });
  calls.push(h.wheel(px, cy, 0, 0, { phase: 'ended' }));
  for (let v = peak, i = 0; v >= 1; v *= 0.94, i++) {
    mid(i);
    await send(v, { momentum: i ? 'changed' : 'began' });
  }
  calls.push(h.wheel(px, cy, 0, 0, { momentum: 'ended' }));
  await Promise.all(calls);
  await h.sleep(900);
  await still();
};
await read('fixture-outline.pdf', 20);
let from = reader.s;
const back = async () => {
  if (reader.zoomed) reader.home();
  if (reader.s !== from) reader.goToPage(20);
  await h.sleep(900);
  await still();
  from = reader.s;
};
for (const [what, key] of [['Esc', 'Escape'], ['0', '0']])
  for (const [way, name] of [[[0, 1], 'down'], [[0, -1], 'up'], [[1, 0], 'on']]) {
    reader.toggleZoomAt(cx + 120, cy);
    await h.waitFor(() => !!reader.zoomed, 4000, 'the close view');
    await h.sleep(600);
    await flick(way, 40, { mid: (i) => i === 25 && h.key(key) });
    same(`the close view pushed ${name} and left with ${what} while it glides: no leaf turned, the book open`, [reader.s - from, !!reader.zoomed, reader.isOpen], [0, false, true]);
    await back();
  }
const n = reader.addNote(reader.spreadPages().right, 0.5, 0.5, '');
n.t = 'A note';
reader.saveNotes();
for (const [peak, at] of [[9, 4], [12, 6]]) {
  ui.openNote(n);
  await h.sleep(400);
  await flick([1, 0], peak, { px: innerWidth * 0.3, mid: (i) => i === at && h.key('Escape') });
  same(`a note is shut while a light push (${peak}) glides on: no leaf turned`, [reader.s - from, !!ui.noteOpen], [0, false]);
  await back();
}
// and after all that a flick is a leaf again
await flick([1, 0], 35);
same('the next flick turns its leaf', reader.s - from, 1);
await flick([-1, 0], 9);
same('and a light one back', reader.s - from, 0);
// the page brought close with two fingers, and made whole again: what comes after that is a push like any other
await h.pinch(cx + 100, cy, 1.6, 8);
await h.sleep(500);
await h.pinch(cx + 100, cy, 0.4, 8);
await h.sleep(900);
await still();
same('(the page is whole again)', !!reader.zoomed, false);
await flick([1, 0], 9);
same('a light flick after that', reader.s - from, 1);
