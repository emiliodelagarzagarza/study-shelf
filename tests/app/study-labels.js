// timeout 110
// Pages are typed by the numbers printed on them, also into the details of a book that was never opened; and where Folio
// does not know those yet, it says so. Then weeks of your own across the chapters, with dates over all of it.
const s = app.study;
await h.waitFor(() => s.loaded, 5000, 'the records');
const details = async (file) => {
  const m = await book(file);
  app.selectBook(m.id);
  await h.sleep(700);
  ui.openDetails(app.metas.find((x) => x.id === m.id));
  await h.waitFor(() => $('#pl-own') && shown('#pl-own'), 6000, 'the list in its details');
  await h.sleep(300);
  $('#pl-own').open = true;
  await h.sleep(200);
  return app.metas.find((x) => x.id === m.id);
};
const add = async (title, from, to) => {
  $('#pl-own').open = true;
  for (const [id, v] of [['pl-own-title', title], ['pl-own-from', from], ['pl-own-to', to]]) $(`#${id}`).value = v;
  await press('[data-act="pl-own-add"]');
  await h.sleep(250);
  return words('#pl-own-say');
};

// ---- the PDF names its own pages: i to xvi, then 1. That is known from the moment it is added
let m = await details('labels.pdf');
h.check('its page names are known, so nothing is said about them', !shown('#pl-own-nums'));
await add('Problem set 1', '30', '33');
await add('Preface', 'iii', 'ix');
same('printed 30 to 33 are the 46th page of the file to the 49th, and iii to ix the 3rd to the 9th', s.rec(m.id).own.map((o) => [o.title, o.from, o.to]), [['Problem set 1', 46, 49], ['Preface', 3, 9]]);
ui.closePanel();
await h.sleep(300);

// ---- the numbers are only printed on the pages: they are read when the book is opened
m = await details('fixture-textbook.pdf');
h.check('it says that the printed numbers are not known yet', shown('#pl-own-nums') && /first open/.test(words('#pl-own-nums')), words('#pl-own-nums'));
await h.snap('not-known-yet', { scale: 0.7 });
ui.closePanel();
await h.sleep(300);
m = await read('fixture-textbook.pdf', 20);
await h.waitFor(() => reader.meta.nums, 60000, 'the printed numbers');
ui.openBook('plan');
await h.sleep(600);
h.check('once they have been read, nothing is said any more', !shown('#pl-own-nums'));

// ---- weeks across the chapters
await press('#pl-deep [data-deep="0"]');
await h.sleep(300);
const name = (n) => reader.pageName(n);
const at = (printed) => Array.from({ length: m.pages }, (_, i) => i + 1).find((n) => name(n) === String(printed));
for (const [t, a, b] of [['Week 1', 1, 40], ['Week 2', 41, 80]]) await add(t, String(a), String(b));
same('both weeks are at their printed pages', s.rec(m.id).own.map((o) => [o.title, o.from, o.to]), [['Week 1', at(1), at(40)], ['Week 2', at(41), at(80)]]);
const row = (t) => $$('.pl-row').find((x) => x.querySelector('b').textContent.startsWith(t));
h.check('and the list calls them by those', /1–40/.test(words(row('Week 1'))) && /41–80/.test(words(row('Week 2'))), [words(row('Week 1')), words(row('Week 2'))]);
$('#pl-dates').open = true;
const today = s.today();
$('#pl-end').value = new Date((today + 20) * 86400000).toISOString().slice(0, 10);
await press('[data-act="pl-spread"]');
await h.sleep(400);
const due = s.rec(m.id).due;
const [one, two] = s.rec(m.id).own.map((o) => due[o.k]);
h.check('the first week is due before the second, and none after the last day', one != null && one < two && Math.max(...Object.values(due)) === today + 20, [one - today, two - today, Object.values(due).map((d) => d - today)]);
await h.snap('weeks', { scale: 0.7 });
