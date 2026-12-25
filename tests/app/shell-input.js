// timeout 90
// What only the Mac window can show: files dragged in from the Finder, the mouse passing over things, and the Tab key.
await book('fixture-outline.pdf');
const before = app.metas.length;
await h.drop([h.fixturePath('fixture-plain.pdf'), h.fixturePath('fixture-book.txt')]);
await h.waitFor(() => app.metas.length === before + 2, 30000, 'the two books that were dropped').then(() => h.check('files dropped from the Finder become books', true, app.metas.map((m) => m.fileName)), (e) => h.check('files dropped from the Finder become books', false, String(e)));
await h.sleep(1200);
const b = h.center('#study-btn');
await h.mouse('move', b.x, b.y);
await h.sleep(200);
h.check('the mouse over a button is felt', $('#study-btn').matches(':hover'), getComputedStyle($('#study-btn')).backgroundColor);
await h.mouse('move', innerWidth / 2, innerHeight / 2);
await h.sleep(200);
h.check('… and that it has gone again', !$('#study-btn').matches(':hover'));
await press('#study-btn');
await h.sleep(500);
const name = (el) => (el && el !== document.body ? `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} ${(el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30)}` : 'nothing');
const seen = [];
for (let i = 0; i < 14; i++) {
  await h.key('Tab');
  await h.sleep(40);
  seen.push(name(document.activeElement));
}
h.log('Tab goes to: ' + seen.join(' | '));
h.check('Tab reaches the buttons', seen.some((s) => s.startsWith('button')), seen.length);
await h.snap('tab', { scale: 1 });
