// timeout 120
// "Go to page": what is typed there holds, whatever else goes on, and the search can be had from it.
const m = await read('fixture-textbook.pdf', 60);
await h.waitFor(() => !!m.nums, 60000, 'the numbers printed on the pages');
const lies = () => [reader.spreadPages().left, reader.spreadPages().right].map((n) => n && reader.pageName(n));
const open = async () => {
  ui.pokeChrome(60000);
  await h.sleep(80);
  await press('#rb-pages');
  await h.waitFor(() => document.activeElement === $('#goto-num'), 3000, 'the cursor');
};
const back = async () => {
  reader.goToPage(60);
  await h.sleep(1300);
  await still();
};
for (const n of [1, 2]) {
  await back();
  for (let i = 0; i < n; i++) await h.key('ArrowRight');
  await open();
  await h.type('84');
  await h.sleep(1200); // (the leaves have come down)
  await h.key('Enter');
  await h.sleep(400);
  await still();
  h.check(`84 typed while ${n === 1 ? 'a leaf is' : 'two leaves are'} in the air, and Enter after that`, lies().includes('84'), lies());
}
await back();
const was = lies();
await open();
await h.type('84');
await h.key('Backspace');
await h.key('Backspace');
await h.key('Enter');
await h.sleep(600);
await still();
same('a number typed and rubbed out again: the book stays where it is', lies(), was);
for (const typed of ['', '1']) {
  await open();
  if (typed) await h.type(typed);
  await h.key('f', { meta: true });
  await h.sleep(500);
  same(`Command-F ${typed ? 'with a number begun' : 'at once'}: the search is there, with the cursor in it`, [!!ui.panelMode, shown('#goto'), document.activeElement && document.activeElement.type], [true, false, 'search']);
  ui.closePanel();
  await h.sleep(400);
}
same('and the book is where it was', lies(), was);

// ---------------------------------------------------------------- Enter goes where a number has led, and else nowhere
const flick = async () => {
  const [x, y] = [innerWidth / 2 + 160, innerHeight / 2];
  await h.mouse('move', x, y);
  await h.swipe(x, y, 160, 0, 8);
};
await back();
await h.key('ArrowRight');
await h.sleep(300);
await still();
const next = lies();
for (const [text, wait, to] of [['p. 84', 1300, null], ['84.', 1300, '84'], ['', 1300, null], ['', 300, null], ['p. 84', 300, null]]) {
  await back();
  await open();
  if (text) await h.type(text);
  await flick();
  await h.sleep(wait);
  await h.key('Enter');
  await h.sleep(500);
  await still();
  const at = lies();
  h.check(`${text ? `“${text}”` : 'nothing'} typed, a leaf turned, and Enter ${wait < 1000 ? 'while it is in the air' : 'after that'}: ${to ? `page ${to}` : 'the book stays where it is'}`, to ? at.includes(to) : `${at}` === `${next}`, [at, next]);
}
// another app comes to the front: the field is told so, and has the grey number in it as if it had been typed
await back();
await open();
$('#goto-num').dispatchEvent(new FocusEvent('blur'));
await flick();
await h.sleep(1300);
$('#goto-num').dispatchEvent(new FocusEvent('focus'));
await h.key('Enter');
await h.sleep(500);
await still();
same('the same after a look at another app', lies(), next);

// what is printed on this page is said of the page that lies open, not of one typed above it
await read('fixture-outline.pdf', 20);
await h.sleep(400);
await open();
await h.type('30');
await press('#goto-own');
await h.key('a', { meta: true });
await h.type('100');
await h.key('Enter');
await h.sleep(500);
const right = reader.spreadPages().right;
same('a number given to this page is given to this page', [right, reader.pageName(right)], [21, '100']);

