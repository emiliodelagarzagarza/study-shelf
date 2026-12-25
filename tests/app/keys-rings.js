// timeout 120
// The Tab key, all the way round, with everything that can lie open: each stop can be seen, lies on top, and says that it has the keys.
await book('fixture-textbook.pdf');
await book('fixture-book.txt');
const m = await read('fixture-outline.pdf', 6);
await app.study.addCard({ book: m.id, page: 6, box: [0.1, 0.1, 0.9, 0.5], front: { t: 'Question' }, back: { t: 'Answer' } });
await app.study.addCard({ book: m.id, page: 8, box: [0.1, 0.1, 0.9, 0.5], front: { t: 'Another' }, back: { t: 'Answer' } });
reader.toggleBookmark();
await h.sleep(500);
const called = (el) => `${el.id ? '#' + el.id : el.tagName.toLowerCase()} “${(el.getAttribute('aria-label') || el.textContent || el.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 30)}”`;
const outlined = (el) => {
  const cs = getComputedStyle(el);
  return cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1;
};
/** How much of it can be seen, with everything it lies in. */
const clear = (el) => {
  let o = 1;
  for (let x = el; x; x = x.parentElement) {
    const cs = getComputedStyle(x);
    if (cs.visibility === 'hidden' || cs.display === 'none') return 0;
    o *= Number(cs.opacity);
  }
  return o;
};
const round = async (name, most = 100) => {
  if (document.activeElement !== document.body) document.activeElement.blur();
  const met = new Set();
  const bad = [];
  let ends = 0;
  for (let i = 0; i < most; i++) {
    await h.key('Tab');
    await h.sleep(20);
    const el = document.activeElement;
    // (it goes on from where the mouse last pressed, over the end of the page, and round from its beginning)
    if (!el || el === document.body) {
      if (++ends > 1) break;
      continue;
    }
    if (met.has(el)) break;
    met.add(el);
    const tick = el.matches('[type="checkbox"]') ? el.parentElement.querySelector('.tick') : null; // (what is drawn in its place)
    const face = tick || el;
    const r = face.getBoundingClientRect();
    const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
    if (clear(face) < 0.05 || !r.width || x < 0 || y < 0 || x > innerWidth || y > innerHeight) bad.push(`${called(el)} cannot be seen`);
    else {
      const top = document.elementFromPoint(x, y);
      const label = el.closest('label');
      if (!top || !(el === top || el.contains(top) || top.contains(el) || (label && label.contains(top)))) bad.push(`${called(el)} lies under ${top ? called(top.closest('button, .pop, #panel') || top) : 'nothing'}`);
    }
    if (!outlined(face) && !el.matches('select, textarea, input:not([type="checkbox"], [type="range"], [type="radio"])')) bad.push(`${called(el)} has no ring`);
  }
  h.check(`${name}: ${met.size} stops, all of them seen`, met.size > 2 && !bad.length, bad.slice(0, 8).join('; '));
};
const away = async () => {
  ui.closePopovers();
  if (ui.panelMode) ui.closePanel();
  await h.sleep(350);
};
for (const tab of ['contents', 'plan', 'pages', 'flags', 'cards']) {
  ui.openBook(tab);
  await h.sleep(500);
  await round(`the book’s panel, ${tab}`);
  if (tab === 'plan') await h.snap('panel', { scale: 0.6 });
  await away();
}
ui.pokeChrome(60000);
await h.sleep(350);
await round('the open book');
await shut();
await round('the shelf');
const shelf = app.createShelf('MATH 101');
await app.setBookShelf(app.metas.find((x) => x.id === m.id), shelf.id);
ui.openShelfPanel({ shelfId: shelf.id, label: shelf.name });
await h.sleep(500);
await round('the shelf’s panel');
$('.checks input').focus();
await h.key('Tab');
await h.sleep(60);
await h.snap('checks', { scale: 0.6 });
await away();
await press('#study-btn');
await h.sleep(500);
for (const t of ['today', 'books', 'ask']) {
  const b = $$(`#panel [data-tab="${t}"]`).find(shown);
  if (b) await press(b);
  await h.sleep(300);
  await round(`the Study panel, ${t}`);
}
await away();
ui.openSettings();
await h.sleep(500);
await round('the settings');
const paper = $$('#pe-lib [data-ptype]').find((b) => b.getAttribute('aria-checked') === 'false');
paper.focus();
await h.key(' ');
await h.sleep(200);
const at = document.activeElement;
same('a paper chosen with the keyboard: it stays there', [at.dataset.ptype, at.getAttribute('aria-checked'), app.libraryPaper.type], [paper.dataset.ptype, 'true', paper.dataset.ptype]);
h.check('and no book was opened behind it', !reader.isOpen && ui.panelMode === 'settings', ui.panelMode);
await away();
await h.key('Tab');
h.check('with the panel gone no button is left out', !$$('#bar button, #tray button').some((b) => b.tabIndex < 0));
