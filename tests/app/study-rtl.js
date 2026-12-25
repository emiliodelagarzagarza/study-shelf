// timeout 90
// A book read from right to left: a part begins at the same page wherever it is opened from.
const s = app.study;
await h.waitFor(() => s.loaded, 5000, 'the records');
let m = await read('fixture-outline.pdf', 5);
await shut();
m = app.metas.find((x) => x.id === m.id);
m.rtl = true; // (as the switch in its details sets it)
await read('fixture-outline.pdf', 40);
const own = () => app.metas.find((x) => x.id === m.id);
const two = s.planOf(own()).rows.find((r) => r.title.startsWith('2. '));
const open = () => Object.values(reader.spreadPages());
const lies = async () => {
  await h.waitFor(() => reader.isOpen && reader.phase === 'reading', 20000, 'the book');
  await h.sleep(400);
  await still();
};
ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length, 6000, 'the list');
await h.sleep(400);
const go = $$('.pl-row').find((x) => words(x).startsWith('2. ')).querySelector('.pl-go');
const page = +go.dataset.page;
await press(go);
await lies();
h.check('the row in the list leads to its first page', open().includes(page), [open(), page]);
if (ui.panelMode) ui.closePanel();
await shut();

s.setDue(own(), two.k, s.today() + 1);
await h.key('s');
await h.sleep(500);
const row = $$('#sy-today [data-go]').find((x) => words(x).startsWith('2. '));
h.check('“To read” names the same page', !!row && +row.dataset.go === page, row && row.dataset.go);
await press(row);
await lies();
h.check('… and opens the book there', open().includes(page), [open(), page]);
await shut();

s.tick(own(), two.k, true);
later(2);
window.dispatchEvent(new Event('focus'));
await h.sleep(400);
ui.openReview({ kind: 'recall' });
await h.waitFor(() => ui.review && ui.review.ready, 4000, 'the recall');
await press('[data-act="rv-open"]');
await lies();
h.check('“Open the chapter” in a recall leads there too', open().includes(page), [open(), page]);
