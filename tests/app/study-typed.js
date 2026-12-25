// timeout 110
// Numbers and days as they are typed: the pages of an assignment out of the syllabus, before Folio has read what is printed
// on the pages; days set by hand, beside those "Set the dates" lays; and a page to go to, typed the moment its field is up.
const s = app.study;
await book('fixture-textbook.pdf'); // (its page 17 is printed 1)
const id = app.metas[0].id;
const read0 = reader.readNumbers;
reader.readNumbers = async () => {}; // (reading the numbers takes its time in a book of this size: here until it is let go)
app.openBookById(id);
await h.waitFor(() => reader.isOpen && reader.phase === 'reading' && !!reader.doc, 25000, 'the book');
await still();
const m = reader.meta;
const bars = async () => {
  ui.pokeChrome(60000);
  await h.sleep(300);
};
const chapters = async () => {
  await bars();
  if (!shown('#panel')) await press('#now-btn');
  await h.sleep(500);
  if (!shown('#pl-list')) await press('#panel [data-tab="plan"]');
  await h.waitFor(() => shown('#pl-sum'), 5000, 'the list');
};
const row = (title) => $$('.pl-row').find((li) => li.querySelector('.pl-go b').textContent === title);
const pagesIn = (title) => words(row(title).querySelector('small span'));
const when = (title) => words(row(title).querySelectorAll('small > *')[2]);
const more = (li) => press(li.querySelector('[data-act="pl-more"]'));
const add = async (title, from, to) => {
  if (!$('#pl-own').open) await press('#pl-own summary');
  await h.sleep(200);
  await press('#pl-own-title');
  for (const text of [title, from, to]) {
    if (text) await h.type(text);
    await h.key('Enter');
  }
  await h.sleep(250);
  return words('#pl-own-say');
};
const own = (title) => s.rec(id).own.find((o) => o.title === title);
const kept = async () => (await stored('folio-study', 'books')).find((r) => r.id === id);

// ---------------------------------------------------------------- an assignment, typed as it stands in the syllabus
await chapters();
if (!$('#pl-own').open) await press('#pl-own summary');
await h.sleep(200);
h.check('the numbers are not known yet, and it says what to do', !m.nums && /Type them as they are printed/.test(words('#pl-own-nums')), words('#pl-own-nums'));
same('typed', await add('Reading for Tuesday', '214', '239'), 'Added “Reading for Tuesday”, pages 214–239');
same('one page', await add('Problem 7', '100', ''), 'Added “Problem 7”, page 100');
same('a page the file does not have', await add('Too far', '900', ''), 'Study Shelf does not know a page “900” yet');
for (const f of ['#pl-own-title', '#pl-own-from']) $(f).value = '';
// (its pages are not handed on for others)
await more(row('Reading for Tuesday'));
await h.sleep(200);
await press('[data-act="pl-pdf"]');
await h.sleep(300);
h.check('its pages are not copied while it is not known which they are', /still reading the page numbers/.test(words('#toast')), words('#toast'));
await more(row('Reading for Tuesday'));
await h.sleep(700);
same('kept with what was typed', (await kept()).own.map((o) => o.typed), [['214', '239'], ['100', '']]);
// the numbers are read now
reader.readNumbers = read0;
reader.text.hurry();
await h.waitFor(() => reader.text.ready, 60000, 'its text');
if (!m.nums) reader.textRead();
await h.waitFor(() => !!m.nums, 10000, 'the numbers');
await h.sleep(500);
same('the list still says what was typed', [pagesIn('Reading for Tuesday'), pagesIn('Problem 7')], ['214–239', '100']);
same('and those are the pages that bear the numbers', [own('Reading for Tuesday').from, own('Reading for Tuesday').to, own('Problem 7').from, own('Problem 7').to], [230, 255, 116, 116]);
same('nothing of it waits any more', s.rec(id).own.map((o) => 'typed' in o), [false, false]);
h.check('and the hint is gone', !shown('#pl-own-nums'));
await press(row('Reading for Tuesday').querySelector('.pl-go'));
await h.sleep(600);
await still();
h.check('a press on it leads to the page printed 214', /\b214\b/.test(words('#rb-pages')), words('#rb-pages'));

// ---------------------------------------------------------------- days set by hand
const today = s.today();
const iso = (day) => new RealDate(day * 86400000).toISOString().slice(0, 10);
const setDay = async (f, day) => {
  $(f).value = iso(day);
  $(f).dispatchEvent(new Event('change', { bubbles: true }));
  await h.sleep(200);
};
await chapters();
await more(row('Reading for Tuesday'));
await setDay('#pl-due', today + 4);
const first = $$('.pl-row').find((li) => li.dataset.k.startsWith('o:') && +li.dataset.d === 1);
const title = first.querySelector('.pl-go b').textContent;
await more(first);
await setDay('#pl-due', today + 9);
const before = [when('Reading for Tuesday'), when(title)];
await press('#pl-dates summary');
await h.sleep(300);
same('no day to finish by is proposed from those', $('#pl-end').value, '');
await setDay('#pl-end', today + 90);
await press('[data-act="pl-spread"]');
await h.sleep(400);
same('dates laid over the book leave them alone', [when('Reading for Tuesday'), when(title)], before);
same('and it is said', words('#pl-dates-say'), '2 days you set by hand stay as they are');
const seven = s.rec(id).due[own('Problem 7').k];
h.check('the others have theirs', seven > today && Object.keys(s.rec(id).due).length > 20, [seven - today, Object.keys(s.rec(id).due).length]);
await setDay('#pl-end', today + 30);
await press('[data-act="pl-spread"]');
await h.sleep(400);
same('laid once more, for another day', [when('Reading for Tuesday'), when(title), s.rec(id).due[own('Problem 7').k] < seven], [...before, true]);
await h.sleep(700);
same('which they are is kept', Object.keys((await kept()).hand).length, 2);
h.check('(it is still said of both)', shown('#pl-dates-say'));
if (!shown('[data-act="pl-nodate"]')) await more(row('Reading for Tuesday'));
await press('[data-act="pl-nodate"]');
await h.sleep(300);
same('one of them taken away: what was said of both is gone', shown('#pl-dates-say'), false);
ui.closePanel();
await h.sleep(400);

// ---------------------------------------------------------------- to a page
const at = () => words('#rb-pages');
const lying = () => reader.spreadPages();
const goto = async () => {
  await bars();
  await press('#rb-pages');
  await h.sleep(250);
};
for (const [n, want] of [['14', 30], ['214', 230], ['2', 18]]) {
  await goto();
  same(`the cursor stands in the field, and the page in grey (${n})`, [document.activeElement.id, $('#goto-num').value, $('#goto-num').placeholder !== ''], ['goto-num', '', true]);
  for (const c of n) await h.key(c);
  same('what is typed is in it', $('#goto-num').value, n);
  await h.key('Enter');
  await h.sleep(700);
  await still();
  h.check(`${n} and Enter: there`, !shown('#goto') && [lying().left, lying().right].includes(want), [at(), lying()]);
}
await goto();
const then = lying().left;
await h.key('ArrowRight');
await h.sleep(500);
await still();
same('nothing typed: the arrows turn the page, and the field goes along', [shown('#goto'), lying().left, $('#goto-num').placeholder], [true, then + 2, reader.pageName(lying().right)]);
const there = at();
await h.key('Escape');
await h.sleep(300);
same('Esc puts it away, and the book stays open', [shown('#goto'), reader.isOpen, at()], [false, true, there]);
await h.key('ArrowRight');
await h.sleep(500);
await still();
same('and the keys are the book’s again', lying().left, then + 4);
await goto();
await h.key('3');
await h.key('Escape');
await h.sleep(300);
await goto();
same('a number begun and put away leaves nothing behind', [$('#goto-num').value, $('#goto-num').placeholder], ['', reader.pageName(lying().right)]);
await h.key('Escape');
