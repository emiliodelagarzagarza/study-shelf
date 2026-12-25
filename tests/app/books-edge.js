// timeout 80
// The outer edge of a page rises a little under the mouse. What is pressed there is still the page you see: the first words of
// a left page's lines, the last ones of a right page's, a note in the margin. (It was the page below, which nobody sees.)
const m = await read('fixture-outline.pdf', 6);
/** The mouse comes from the middle of the page to (u, v), as a hand moves it, and stays there. */
const go = async (page, u, v) => {
  const a = onPage(page, 0.5, 0.6);
  const b = onPage(page, u, v);
  for (let i = 0; i <= 14; i++) {
    await h.mouse('move', a.x + ((b.x - a.x) * i) / 14, a.y + ((b.y - a.y) * i) / 14);
    await h.sleep(25);
  }
  await h.sleep(450);
  return b;
};
const held = async (page, at) => {
  const t = await h.waitFor(() => reader.text.words(page), 8000, 'the words');
  const { i, l } = at(t);
  const b = await go(page, (t.xs[i] + t.xe[i]) / 2, (l.y0 + l.y1) / 2);
  const up = !!reader.lifted;
  await h.mouse('down', b.x, b.y);
  await h.waitFor(() => reader.picked, 2500, 'a word to be picked up').catch(() => {});
  await h.mouse('up', b.x, b.y);
  await still();
  await h.sleep(500);
  const word = /[A-Za-z]*$/.exec(t.str.slice(0, i))[0] + /^[A-Za-z]*/.exec(t.str.slice(i))[0];
  return { up, page: reader.picked && reader.picked.page, said: reader.pickedText(), word, box: reader.pickedBox() };
};

const first = await held(6, (t) => {
  const l = t.lines.find((x) => x.x0 < 0.14 && /^[A-Za-z]{2}/.test(t.str.slice(x.a)));
  return { i: l.a, l };
});
h.check('the edge of the left page has risen under the mouse', first.up, JSON.stringify(first));
same('the first word of a line on the left page', [first.page, first.said], [6, first.word]);
h.check('and it has its place on the screen', !!first.box && shown('#picked'));
await h.key('Escape');
await h.sleep(300);

const last = await held(7, (t) => {
  const l = t.lines.reduce((best, x) => (x.x1 > best.x1 ? x : best));
  let i = l.b - 1;
  while (/\s|[.,]/.test(t.str[i])) i--;
  return { i, l };
});
h.log(JSON.stringify(last));
same('the page of the last word of a line on the right page', last.page, 7);
same('that word', last.said, last.word);
await h.key('Escape');
await h.sleep(300);

// a note in the margin
await shut();
await read('fixture-outline.pdf', 6);
reader.addNote(7, 0.93, 0.4).t = 'in the margin';
ui.closePopovers();
await h.sleep(500);
const at = await go(7, 0.93, 0.4);
await h.click(at.x, at.y);
await h.sleep(700);
h.check('a click on a note in the margin opens it', shown('#note-pop') && $('#note-text').value === 'in the margin', `${shown('#note-pop')} ${$('#note-text').value}`);
same('and turns no page', reader.spreadPages(), { left: 6, right: 7 });
await h.snap('note', { scale: 0.6 });
