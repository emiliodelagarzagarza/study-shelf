// timeout 90
// A book whose publisher gave its pages names (“Table of Contents”, “Chapter 1, page 14”): they have room wherever they
// stand, and what stands beside them keeps its own.
const m = await read('named.pdf', 30);
same('its pages have names', [1, 3, 5, 30, 61].map((n) => reader.pageName(n)), ['Inside Front Cover', 'Table of Contents', 'v', 'Chapter 1, page 14', '2-1']);
const box = (s) => $(s).getBoundingClientRect();
const inRow = (ids) => ids.map(box).every((r, i, all) => r.width > 0 && (!i || r.left >= all[i - 1].right - 1));
const whole = (el) => el.scrollWidth <= el.clientWidth + 1;
ui.pokeChrome();
await h.sleep(300);
ui.toggleGoto(true);
await h.sleep(400);
$('#goto-num').blur(); // (while the cursor stands in the field, the page's name is only grey in it)
h.check('“Go to a page” shows the whole name', $('#goto-num').value === 'Chapter 1, page 15' && whole($('#goto-num')) && whole($('#goto-own')), [$('#goto-num').value, $('#goto-num').scrollWidth, $('#goto-num').clientWidth]);
await h.snap('goto', { scale: 0.7 });
ui.toggleGoto(false);
await h.sleep(200);
ui.openBook('contents');
await h.sleep(600);
await press($$('#panel [data-pane="contents"] [data-page]')[0]);
await h.sleep(1500);
await still();
ui.pokeChrome();
await h.sleep(400);
await h.snap('bar', { scale: 0.7 });
const row = ['#rb-back', '#rb-prev', '#rb-pages', '#rb-next', '#rb-pen'];
h.check('the way back, the arrows and the pages stand side by side in the bar', shown('#rb-back') && inRow(row), row.map((s) => [s, Math.round(box(s).left), Math.round(box(s).right)]));
h.check('nothing in it is cut off, and it is inside the window', ['#rb-back span', '#rb-left', '#rb-right'].every((s) => whole($(s))) && whole($('#rb-pages')) && box('#tray').left >= 0 && box('#tray').right <= innerWidth, [words('#rb-back'), words('#rb-pages')]);
await app.study.addCard({ book: m.id, page: 3, front: { t: 'What bounds the sum of the series here?' }, back: { t: 'The square root of the time' } });
for (const tab of ['contents', 'cards']) {
  ui.openBook(tab);
  await h.sleep(600);
  const names = $$(`#panel [data-pane="${tab}"] .n`).filter(shown);
  const wide = (el) => el.getBoundingClientRect().width;
  h.check(`${tab}: the names leave the words their room`, names.length > 0 && names.every((n) => wide(n) <= wide(n.parentElement) * 0.46 && (wide(n.parentElement.firstElementChild) > 100 || n.parentElement.firstElementChild.getBoundingClientRect().height < 30)), names.slice(0, 4).map((n) => [words(n), Math.round(wide(n)), Math.round(wide(n.parentElement.firstElementChild))]));
}
await h.snap('cards', { scale: 0.7 });
